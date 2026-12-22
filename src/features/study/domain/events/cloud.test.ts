import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOG_TO_CATALOG, checkEnvelope, cloudTypeOf, toCloudEvent } from '../../../../contracts/events/cloudevents.ts';
import { EVENT_TYPES } from './types.ts';

test('every learning-log event type maps to a valid CloudEvents envelope', () => {
  for (const type of [...EVENT_TYPES, ...Object.keys(LOG_TO_CATALOG)]) {
    const ce = toCloudEvent(
      {
        id: 'e1',
        type,
        hlc: '001766000000000-00000-dev1',
        day: '2026-12-22',
        device: 'dev1',
        account: 'u_1',
        subject: 's',
        item: 'i',
        data: { ok: true },
      },
      { traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01' },
    );
    assert.deepEqual(checkEnvelope(ce), [], type);
    assert.equal(ce.type, cloudTypeOf(type));
    assert.equal(ce.time, new Date(1766000000000).toISOString());
    assert.equal(ce.subject, 's/i');
  }
  assert.equal(cloudTypeOf('answer.given'), 'noema.learn.AttemptRecorded.v1');
  assert.equal(cloudTypeOf('setting.changed'), 'noema.platform.SettingChanged.v1');
  assert.equal(cloudTypeOf('day.active'), 'noema.learn.log.day.active.v1');
  assert.deepEqual(
    checkEnvelope({
      ...toCloudEvent({ id: 'x', type: 'day.active', hlc: 'bad', day: 'd', device: 'd', account: 'a', data: {} }),
      source: 'x',
    }),
    ['source'],
  );
});
