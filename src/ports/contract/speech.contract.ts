/// <reference types="node" />
/**
 * The Speech port contract. `make()` gives a port on a device with the voices given, synthesis, a microphone and a
 * recognizer; `hear(x)` sets what the recognizer hears next (alternatives, or an error code).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { SpeechPort, VoiceInfo } from '../speech.ts';

export interface SpeechHarness {
  readonly port: SpeechPort;
  hear(next: readonly string[] | { readonly error: string }): void;
  /** the voices change (arrive) */
  setVoices(v: readonly VoiceInfo[]): void;
}

export const CONTRACT_VOICES: readonly VoiceInfo[] = [
  { name: 'Anna', lang: 'de-DE' },
  { name: 'Maged', lang: 'ar-SA' },
];

export function speechContract(name: string, make: (voices: readonly VoiceInfo[]) => SpeechHarness): void {
  describe(`Speech contract: ${name}`, () => {
    test('capabilities and voices (name and tag)', () => {
      const { port } = make(CONTRACT_VOICES);
      assert.deepEqual(port.capabilities(), { synth: true, record: true, recognize: true });
      assert.deepEqual(
        port.voices().map(v => [v.name, v.lang]),
        [
          ['Anna', 'de-DE'],
          ['Maged', 'ar-SA'],
        ],
      );
    });

    test('voices that arrive later are announced, until unsubscribed', () => {
      const h = make([]);
      let n = 0;
      const off = h.port.onVoicesChanged(() => n++);
      h.setVoices(CONTRACT_VOICES);
      assert.equal(n, 1);
      assert.equal(h.port.voices().length, 2);
      off();
      h.setVoices([]);
      assert.equal(n, 1);
    });

    test('an utterance with a voice, or with the language only, ends said', async () => {
      const { port } = make(CONTRACT_VOICES);
      assert.deepEqual(await port.utter({ text: 'Brot', tag: 'de-DE', voice: 'Anna', rate: 1 }), { ok: true });
      assert.deepEqual(await port.utter({ text: 'Brot', tag: 'de-DE', voice: null, rate: 0.7 }), { ok: true });
    });

    test('a recording: started, stopped → a clip that can be released', async () => {
      const { port } = make(CONTRACT_VOICES);
      const r = await port.record();
      assert.ok(r.ok);
      const clip = await r.value.stop();
      assert.ok(clip.url.length > 0 && clip.type.length > 0);
      clip.release();
    });

    test('recognition: the alternatives heard, or the recognizer’s error code', async () => {
      const h = make(CONTRACT_VOICES);
      h.hear(['das Brot', 'das Boot']);
      const a = await h.port.recognize({ tag: 'de-DE', alternatives: 5 });
      assert.ok(a.ok);
      assert.deepEqual(a.value, ['das Brot', 'das Boot']);
      h.hear({ error: 'no-speech' });
      const b = await h.port.recognize({ tag: 'de-DE', alternatives: 5 });
      assert.ok(!b.ok);
      assert.equal(b.error.code, 'no-speech');
    });
  });
}
