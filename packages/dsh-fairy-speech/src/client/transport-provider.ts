import type { Context } from '@deepseek-ai/cordis';
import type { FairySpeechTransport } from '../../../dsh-fairy-contracts/client-services';
import { createFairyDiagnostics } from '../../../dsh-fairy-contracts/client-diagnostics.cjs';
const diagnostics = createFairyDiagnostics('dsh-fairy-speech');
const LOCAL_TTS_ENDPOINT = '/fairy-voice';
export function createLocalTtsTransport(fetchImpl: typeof fetch = fetch): FairySpeechTransport {
      const request = (operation: string, url: string, options: RequestInit) => {
        const startedAt = diagnostics.start();
        return Promise.resolve().then(() => fetchImpl(url, options)).then((response) => {
          diagnostics.metric(operation, startedAt, { status: response.status }, { thresholdMs: 100 });
          return response;
        }, (error) => {
          if (error?.name !== 'AbortError') diagnostics.warn(operation, {}, error);
          diagnostics.metric(operation, startedAt, { outcome: 'failure' }, { thresholdMs: 100 });
          throw error;
        });
      };
      return {
        prepare(markdown, signal) {
          return request('speech.prepare.request', LOCAL_TTS_ENDPOINT + '/prepare', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ markdown }), signal
          }).then(async (response) => {
            const value = await response.json();
            if (!response.ok) throw new Error(value?.error?.message || 'Unable to prepare speech.');
            return value.sentences || [];
          });
        },
        status(signal) {
          return request('status.request', LOCAL_TTS_ENDPOINT + '/status', { cache: 'no-store', signal }).then(async (response) => {
            const value = await response.json();
            return response.ok ? value : { available: false, reason: '本地 Fairy 服务未启动。' };
          });
        },
        stream(text, signal) {
          return request('tts.stream.request', LOCAL_TTS_ENDPOINT + '/tts', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal
          });
        }
      };
    }
export const name = 'dsh-fairy-speech-http-provider';
export function apply(ctx: Context): void {
  ctx.provide('fairySpeechTransport', createLocalTtsTransport());
}
