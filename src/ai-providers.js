// =====================================================================
// FINANZAS PERSONALES 2026 - Adaptadores de proveedores de IA
// =====================================================================
// Capa unificada de adaptadores para chat con múltiples proveedores de IA.
// Internamente todos los proveedores se normalizan al formato de chat de OpenAI.
// API: chatCompletion(), discoverModels(), testConnection(), getActiveProvider()
// =====================================================================

// --- Mapa de configuración de proveedores -----------------------------------------------

const PROVIDERS = {
    local: {
        name: 'Local (OpenAI-compatible)',
        baseUrl: 'http://localhost:11434',
        defaultModel: 'gemma3:4b',
        chatEndpoint: '/v1/chat/completions',
        modelsEndpoint: '/v1/models'
    },
    openai: {
        name: 'OpenAI',
        baseUrl: 'https://api.openai.com',
        defaultModel: 'gpt-4o',
        chatEndpoint: '/v1/chat/completions',
        modelsEndpoint: '/v1/models'
    },
    gemini: {
        name: 'Google Gemini',
        baseUrl: 'https://generativelanguage.googleapis.com',
        defaultModel: 'gemini-2.0-flash',
        chatEndpoint: null,
        modelsEndpoint: null
    },
    claude: {
        name: 'Claude',
        baseUrl: 'https://api.anthropic.com',
        defaultModel: 'claude-sonnet-4-20250514',
        chatEndpoint: '/v1/messages',
        modelsEndpoint: null
    }
};

const DEFAULT_SETTINGS = {
    provider: 'local',
    baseUrl: PROVIDERS.local.baseUrl,
    apiKey: '',
    model: PROVIDERS.local.defaultModel
};

// --- Dependencia de storage (inyectada o resuelta automáticamente) ---------------------

let _storage = null;

function getStorage() {
    if (_storage) return _storage;
    if (typeof require === 'function') {
        _storage = require('./storage.js');
    } else if (typeof window !== 'undefined' && window.storage) {
        _storage = window.storage;
    }
    return _storage;
}

// --- Núcleo: getActiveProvider -------------------------------------------

async function getActiveProvider() {
    const storage = getStorage();
    if (!storage || !storage.loadAiSettings) {
        return { ...DEFAULT_SETTINGS };
    }
    const settings = await storage.loadAiSettings();
    if (!settings) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...settings };
}

// --- Timeout -----------------------------------------------------------

const DEFAULT_TIMEOUT_MS = 15000;

// Fetch con AbortController: si el proveedor no responde en `timeoutMs`,
// aborta la petición y rechaza con un error accionable (evita cuelgues de minutos).
// Si `options.signal` viene seteado (cancelación del usuario), se combina con el
// timeout interno: el abort externo propaga su propio AbortError, el timeout
// interno lanza el mensaje amigable.
async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const external = options.signal;
    const onExternalAbort = () => controller.abort();
    if (external) {
        if (external.aborted) {
            controller.abort();
        } else {
            external.addEventListener('abort', onExternalAbort, { once: true });
        }
    }
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
        if (external && external.aborted) {
            // El usuario canceló: propagar el AbortError original.
            throw err;
        }
        if (controller.signal.aborted) {
            throw new Error(`La petición a la IA tardó más de ${Math.round(timeoutMs / 1000)}s y se canceló.`);
        }
        throw err;
    } finally {
        clearTimeout(timeoutId);
        if (external) external.removeEventListener('abort', onExternalAbort);
    }
}

// --- Adaptador: compatible con OpenAI (local + openai) -----------------------

async function openaiCompatibleFetch(settings, messages, opts = {}) {
    const { temperature = 0.3, max_tokens = 500, timeout = DEFAULT_TIMEOUT_MS } = opts;
    const url = `${settings.baseUrl}${PROVIDERS[settings.provider]?.chatEndpoint || PROVIDERS.local.chatEndpoint}`;
    const headers = {
        'Content-Type': 'application/json',
        ...(settings.apiKey ? { 'Authorization': `Bearer ${settings.apiKey}` } : {})
    };

    const body = {
        model: settings.model,
        messages,
        stream: false,
        temperature,
        max_tokens
    };

    const res = await fetchWithTimeout(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: opts.signal
    }, timeout);

    if (!res.ok) {
        throw new Error(`Falló la petición a OpenAI (compatible): ${res.status} ${res.statusText}`);
    }

    const data = await res.json();
    return { text: data.choices[0].message.content };
}

// --- Adaptador: Gemini ---------------------------------------------------

function geminiTranslateMessages(messages) {
    // Si hay varios mensajes de sistema, gana el último.
    const systemMessage = messages.filter(msg => msg.role === 'system').pop();
    const systemInstruction = systemMessage ? { parts: [{ text: systemMessage.content }] } : null;
    const contents = messages
        .filter(msg => msg.role !== 'system')
        .map(msg => ({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: msg.content }]
        }));

    return { contents, systemInstruction };
}

async function geminiFetch(settings, messages, opts = {}) {
    const { temperature = 0.3, max_tokens = 500, timeout = DEFAULT_TIMEOUT_MS } = opts;
    const { contents, systemInstruction } = geminiTranslateMessages(messages);

    const url = `${settings.baseUrl}/v1beta/models/${settings.model}:generateContent`;

    const body = {
        contents,
        generationConfig: {
            temperature,
            maxOutputTokens: max_tokens
        },
        ...(systemInstruction ? { systemInstruction } : {})
    };

    const res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            // La API key va en el header (x-goog-api-key), no en la URL:
            // la URL puede quedar en logs/proxies/historial.
            'x-goog-api-key': settings.apiKey
        },
        body: JSON.stringify(body),
        signal: opts.signal
    }, timeout);

    if (!res.ok) {
        throw new Error(`Falló la petición a Gemini: ${res.status} ${res.statusText}`);
    }

    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return { text };
}

// --- Adaptador: Claude ---------------------------------------------------

async function claudeFetch(settings, messages, opts = {}) {
    const { temperature = 0.3, max_tokens = 500, timeout = DEFAULT_TIMEOUT_MS } = opts;

    // Si hay varios mensajes de sistema, gana el último.
    const systemMessage = messages.filter(msg => msg.role === 'system').pop();
    const systemPrompt = systemMessage ? systemMessage.content : null;
    const claudeMessages = messages
        .filter(msg => msg.role !== 'system')
        .map(msg => ({ role: msg.role, content: msg.content }));

    const headers = {
        'Content-Type': 'application/json',
        'x-api-key': settings.apiKey,
        'anthropic-version': '2023-06-01',
        // Requerido por Anthropic para llamadas directas desde el navegador (CORS)
        'anthropic-dangerous-direct-browser-access': 'true'
    };

    const body = {
        model: settings.model,
        messages: claudeMessages,
        max_tokens,
        temperature,
        ...(systemPrompt ? { system: systemPrompt } : {})
    };

    const res = await fetchWithTimeout(`${settings.baseUrl}${PROVIDERS.claude.chatEndpoint}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: opts.signal
    }, timeout);

    if (!res.ok) {
        throw new Error(`Falló la petición a Claude: ${res.status} ${res.statusText}`);
    }

    const data = await res.json();
    const text = data.content?.[0]?.text || '';
    return { text };
}

// --- Interno: despacho con ajustes explícitos -------------------------

// Revalida la URL justo antes de enviar la API key: cubre configuraciones guardadas
// antes de exigir https (la validación del modal solo corre al guardar).
function assertSecureBaseUrl(settings) {
    if (!isSecureProviderUrl(settings.baseUrl)) {
        throw new Error('La URL del proveedor debe usar https (http solo para localhost o la red local). Corregila en Ajustes de IA.');
    }
}

async function _dispatchWithSettings(settings, messages, opts) {
    assertSecureBaseUrl(settings);
    switch (settings.provider) {
        case 'local':
        case 'openai':
            return openaiCompatibleFetch(settings, messages, opts);
        case 'gemini':
            return geminiFetch(settings, messages, opts);
        case 'claude':
            return claudeFetch(settings, messages, opts);
        default:
            throw new Error(`Proveedor desconocido: ${settings.provider}`);
    }
}

// --- Público: chatCompletion --------------------------------------------

async function chatCompletion(messages, opts = {}) {
    const settings = await getActiveProvider();
    return _dispatchWithSettings(settings, messages, opts);
}

// --- Público: discoverModels --------------------------------------------

async function discoverModels(settings) {
    const providerConfig = PROVIDERS[settings.provider];
    if (!providerConfig || !providerConfig.modelsEndpoint) {
        return [];
    }

    if (!isSecureProviderUrl(settings.baseUrl)) {
        return [];
    }

    try {
        const url = `${settings.baseUrl}${providerConfig.modelsEndpoint}`;
        const headers = settings.apiKey ? { 'Authorization': `Bearer ${settings.apiKey}` } : {};

        const res = await fetchWithTimeout(url, { headers }, 8000);
        if (!res.ok) return [];

        const data = await res.json();
        const models = data.data || data.models || [];
        return models.map(m => m.id || m.name).filter(Boolean);
    } catch {
        return [];
    }
}

// --- Público: testConnection --------------------------------------------

async function testConnection(settings) {
    try {
        const testMessages = [{ role: 'user', content: 'Hi' }];
        await _dispatchWithSettings(settings, testMessages, { max_tokens: 5, timeout: 10000 });
        return { ok: true };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

// Pura: valida que un valor sea una URL http(s) bien formada.
function isValidHttpUrl(value) {
    try {
        const { protocol } = new URL(value);
        return protocol === 'http:' || protocol === 'https:';
    } catch {
        return false;
    }
}

// Pura: https siempre; http solo hacia loopback o red privada (Ollama local o en
// la LAN). Evita mandar la API key en claro a un host público.
function isSecureProviderUrl(value) {
    if (!isValidHttpUrl(value)) return false;
    const { protocol, hostname } = new URL(value);
    if (protocol === 'https:') return true;

    const host = hostname.replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;

    const octets = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!octets) return false;
    const [a, b] = [Number(octets[1]), Number(octets[2])];
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

// --- Exportaciones ------------------------------------------------------------

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        PROVIDERS,
        DEFAULT_SETTINGS,
        DEFAULT_TIMEOUT_MS,
        fetchWithTimeout,
        getActiveProvider,
        chatCompletion,
        openaiCompatibleFetch,
        geminiTranslateMessages,
        geminiFetch,
        claudeFetch,
        discoverModels,
        testConnection,
        isValidHttpUrl,
        isSecureProviderUrl
    };
}

if (typeof window !== 'undefined') {
    window.aiProviders = {
        PROVIDERS,
        DEFAULT_SETTINGS,
        getActiveProvider,
        chatCompletion,
        discoverModels,
        testConnection,
        isValidHttpUrl,
        isSecureProviderUrl
    };
}
