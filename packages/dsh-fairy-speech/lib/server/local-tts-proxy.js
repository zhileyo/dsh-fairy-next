import { boundCloudVoice } from './tts-config.js';
import { isCloudTts } from './cloud-voice.js';
/* Local TTS transport and PCM forwarding have no route or settings ownership. */
export function createPcmStreamHandler() {
  return {
    async pipe(response, res, signal) {
      if (!response.body) throw Object.assign(new Error('local synthesis returned no audio'), { code: 'local-service-failed' });
      try {
        for await (const chunk of response.body) {
          if (signal.aborted) break;
          if (!res.write(Buffer.from(chunk))) {
            await new Promise((resolve) => {
              let settled = false;
              const finish = () => {
                if (settled) return;
                settled = true;
                res.removeListener('drain', finish);
                res.removeListener('close', finish);
                signal.removeEventListener('abort', finish);
                resolve();
              };
              res.once('drain', finish);
              res.once('close', finish);
              signal.addEventListener('abort', finish, { once: true });
            });
          }
        }
      } finally {
        // Breaking an async iterator does not close every fetch implementation's
        // body immediately. Explicitly cancel an aborted stream so session
        // switches, reloads, and client disconnects release the socket now.
        if (signal.aborted && typeof response.body.cancel === 'function') {
          await response.body.cancel().catch((error) => {
            if (!signal.aborted && error?.name !== 'AbortError') throw error;
          });
        }
      }
    },
  };
}

/* A streaming response is active after fetch() resolves, so release() owns
 * the parent abort bridge until its consumer has finished with the PCM body. */
function openLocalStream(url, options, timeoutMs, parentSignal, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('timeout'), timeoutMs);
  const onAbort = () => controller.abort(parentSignal?.reason || 'client-aborted');
  if (parentSignal?.aborted) onAbort();
  else parentSignal?.addEventListener('abort', onAbort, { once: true });
  const release = () => {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onAbort);
  };
  return fetchImpl(url, { ...options, signal: controller.signal }).catch((error) => {
    release();
    if (controller.signal.aborted) throw Object.assign(new Error(String(controller.signal.reason)), { code: controller.signal.reason });
    throw Object.assign(new Error('local service unavailable'), { code: 'local-service-unavailable' });
  }).then((response) => ({ response, release }));
}

export function createLocalTtsTransport({
  fetchImpl = fetch,
  ttsUrl,
  docsUrl,
  referenceAudioPath,
  referencePrompt,
  resolveConfig,
  validateReference,
  ttsTimeoutMs,
  statusTimeoutMs,
} = {}) {
  /* The UI can repoint the bridge at another engine without a restart, so the
   * endpoint and reference clip are read per request when a resolver is given. */
  const current = () => (typeof resolveConfig === 'function'
    ? resolveConfig()
    : { ttsUrl, docsUrl, referenceAudioPath, referencePrompt });
  const stream = (url, options, timeoutMs, signal) => openLocalStream(url, options, timeoutMs, signal, fetchImpl);
  /* Engines that need a token get it as a Bearer header; unset means no header,
   * so a plain local GPT-SoVITS install keeps working unchanged. */
  const authHeaders = (config) => {
    const key = typeof config?.apiKey === 'string' ? config.apiKey.trim() : '';
    return key ? { authorization: `Bearer ${key}` } : {};
  };
  const gptSovitsBody = (text, config) => ({ text, text_lang: 'zh', ref_audio_path: config.referenceAudioPath, prompt_text: config.referencePrompt, prompt_lang: 'zh', text_split_method: 'cut5', batch_size: 1, media_type: 'raw', streaming_mode: 1, fragment_interval: 0.14, parallel_infer: false });
  const localTtsRequest = (text, config) => {
    let body = gptSovitsBody(text, config);
    if (isCloudTts(config)) {
      const voice = config.voiceMode === 'clone' ? boundCloudVoice(config) : config.voice;
      if (!config.model || !voice) throw Object.assign(new Error('请配置模型和音色；复刻模式需要先上传素材创建音色'), { code: 'cloud-voice-missing' });
      body = { model: config.model, input: text, voice, response_format: config.responseFormat };
      if (config.protocol === 'siliconflow' && config.responseFormat === 'pcm') {
        if (![8000, 16000, 24000, 32000, 44100].includes(config.rawSampleRate)) throw Object.assign(new Error('PCM 采样率不受支持'), { code: 'tts-config-invalid' });
        body.sample_rate = config.rawSampleRate;
      }
    }
    return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(config) },
    body: JSON.stringify(body),
    redirect: 'error',
  }; };
  return {
    async status(signal, override) {
      const config = override || current();
      const { response, release } = await stream(config.docsUrl, { method: 'GET', headers: authHeaders(config) }, statusTimeoutMs, signal);
      try {
        if (!response.ok) throw Object.assign(new Error(`Fairy status returned ${response.status}`), { code: 'status-http', status: response.status });
        await response.body?.cancel();
        if (!isCloudTts(config) && validateReference) {
          try { await validateReference(config); }
          catch (error) {
            if (error.code !== 'reference-audio-unavailable') throw error;
            return { available: true, reason: null, note: '连接正常；参考音频未上传或已丢失，请上传素材后试听' };
          }
        }
        return { available: true, reason: null, ...(isCloudTts(config) ? { note: '鉴权探活通过；模型与音色请用试听验证' } : {}) };
      } finally { release(); }
    },
    stream(text, signal, override) {
      const config = override || current();
      if (!isCloudTts(config)) validateReference?.(config);
      return stream(config.ttsUrl, localTtsRequest(text, config), ttsTimeoutMs, signal).then((result) => ({
        ...result, audioFormat: isCloudTts(config) ? config.responseFormat : 'pcm',
        sampleRate: config.protocol === 'openai' ? 24000 : config.rawSampleRate || 32000,
      }));
    },
  };
}
