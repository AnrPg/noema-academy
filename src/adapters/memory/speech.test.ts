/// <reference types="node" />
import { speechContract } from '../../ports/contract/speech.contract.ts';
import { memorySpeech } from './speech.ts';

speechContract('memory', voices => {
  const port = memorySpeech(voices);
  return {
    port,
    hear: x => port.heard.push('error' in x ? { code: x.error, message: x.error } : x),
    setVoices: v => {
      port.setVoices(v);
    },
    noSynthesis: () => {
      port.setCapabilities({ synth: false });
    },
    silentNext: () => void port.outcomes.push({ ok: false, code: '' }),
    denyMicrophone: () => void port.recordFailures.push({ code: 'not-allowed', message: 'Permission denied' }),
  };
});
