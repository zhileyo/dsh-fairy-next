import { createGptSovitsDeployment } from '../packages/dsh-fairy-speech/lib/server/gpt-sovits-deploy.js';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { createServer } from 'node:http';
import { saveReferenceAudio } from '../packages/dsh-fairy-speech/lib/server/tts-config.js';

const deployment = createGptSovitsDeployment();
const reference = process.argv[2];
const prompt = process.argv[3];
let previous = '';
const timer = setInterval(async () => {
  const status = await deployment.snapshot();
  const summary = `${status.phase}: ${status.message}\n${status.log.slice(-800)}`;
  if (summary !== previous) { console.log(summary); previous = summary; }
  if (!status.busy) {
    clearInterval(timer);
    process.exitCode = status.phase === 'ready' ? 0 : 1;
    try {
      if (status.phase === 'ready' && reference && prompt) {
        console.log('请求真实模型合成…');
        const response = await fetch(`http://127.0.0.1:${status.port}/tts`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            text: '检测完成。今天的系统运行正常。',
            text_lang: 'zh', prompt_lang: 'zh', prompt_text: prompt,
            ref_audio_path: resolve(reference), media_type: 'wav', streaming_mode: false,
          }),
          signal: AbortSignal.timeout(180_000),
        });
        if (!response.ok) throw new Error(`真实合成失败：HTTP ${response.status} ${await response.text()}`);
        const audio = Buffer.from(await response.arrayBuffer());
        if (audio.length <= 44 || audio.toString('ascii', 0, 4) !== 'RIFF') throw new Error('真实合成未返回有效 WAV');
        const output = `${resolve(reference)}.generated.wav`;
        await writeFile(output, audio);
        console.log(`真实模型合成通过：${audio.length} 字节，${output}`);
        await saveReferenceAudio({ audioBase64: (await readFile(resolve(reference))).toString('base64'), filename: basename(reference), promptText: prompt });
        const { createFairyVoiceHandlers } = await import('../packages/dsh-fairy-speech/lib/index.js');
        const handlers = createFairyVoiceHandlers();
        const proxy = createServer(handlers.tts);
        try {
          await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
          const response = await fetch(`http://127.0.0.1:${proxy.address().port}/fairy-voice/tts`, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ text: '主人，语音系统已经准备好了。' }), signal: AbortSignal.timeout(180_000),
          });
          if (!response.ok) throw new Error(`插件合成失败：HTTP ${response.status} ${await response.text()}`);
          const pcm = Buffer.from(await response.arrayBuffer());
          if (pcm.length < 1600 || pcm.length % 2 || response.headers.get('x-fairy-sample-rate') !== '32000') throw new Error('插件未返回有效的 32 kHz PCM');
          await writeFile(`${resolve(reference)}.generated.pcm`, pcm);
          console.log(`Fairy 真实流式合成通过：${pcm.length} 字节，32 kHz PCM`);
        } finally {
          handlers.dispose();
          proxy.closeIdleConnections();
          await new Promise((resolve) => proxy.close(resolve));
        }
      }
    } catch (error) {
      process.exitCode = 1;
      console.error(error);
    } finally { await deployment.stop(); }
  }
}, 10_000);
process.once('SIGINT', async () => { clearInterval(timer); await deployment.stop(); });
process.once('SIGTERM', async () => { clearInterval(timer); await deployment.stop(); });
try { await deployment.start(); } catch (error) { clearInterval(timer); throw error; }
