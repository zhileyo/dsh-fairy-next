import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createGptSovitsDeployment } from './gpt-sovits-deploy.js';

export function createTtsDeployment(options = {}) {
  const engines = { 'gpt-sovits': createGptSovitsDeployment(options) };
  let selected = 'gpt-sovits';
  let operation = Promise.resolve();
  const validate = (id) => {
    if (!Object.hasOwn(engines, id)) throw new Error('语音引擎无效');
    return id;
  };
  const serialize = (fn) => {
    const result = operation.then(fn);
    operation = result.catch(() => {});
    return result;
  };
  const snapshot = async (id = selected) => {
    validate(id);
    const states = await Promise.all(Object.values(engines).map((engine) => engine.snapshot()));
    return { ...states.find((state) => state.engine === id), engines: states };
  };
  return {
    snapshot,
    deploy: (id = selected) => serialize(async () => {
      validate(id);
      selected = id;
      await engines[id].deploy();
      return snapshot(id);
    }),
    start: (id = selected) => serialize(async () => {
      validate(id);
      selected = id;
      await engines[id].start();
      return snapshot(id);
    }),
    stop: (id = selected) => serialize(async () => {
      validate(id);
      await engines[id].stop();
      return snapshot(id);
    }),
    resume: async () => {
      const home = options.home || process.env.DSH_HOME || join(homedir(), '.dsh');
      let config;
      try { config = JSON.parse(await readFile(join(home, 'fairy-voice', 'tts-config.json'), 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') return; throw error; }
      selected = 'gpt-sovits';
      // 被移除的引擎配置不能触发另一套模型自动下载或启动。
      if (config.protocol !== 'gpt-sovits') return;
      await engines[selected].resume();
    },
    dispose: () => serialize(() => Promise.all(Object.values(engines).map((engine) => engine.dispose()))),
  };
}
