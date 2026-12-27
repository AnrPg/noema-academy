/**
 * MessagingStore over cloud/sql/institutions/048_messaging.sql (plan TH1-COMM, docs/adr/082), in the tenancy transaction:
 * row-level security names the person (rules inConversation = inst.person_in_conversation, announcedTo =
 * inst.person_announced_to); who an announcement reaches and what the rules of a conversation need are answered by the
 * security-definer functions inst.comm_audience and inst.comm_pair_facts, for the person asking. Changes are
 * compare-and-swaps on the revision. Statements are parameterised; lists travel as text[].
 */
import type {
  AnnounceAudience,
  AnnounceScope,
  Announcement,
  AnnouncementStatus,
  Conversation,
  GuardianContact,
  GuardianRules,
  Message,
  MessagingRules,
  MinorContact,
  PairFacts,
} from '../../contracts/messaging.ts';
import type { Audience, DueAnnouncements, MessagingStore } from '../../ports/messaging.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null): number | null => (v === null ? null : Number(v));

interface AnnouncementRow {
  id: string;
  tenant_id: string;
  scope: AnnounceScope;
  unit_id: string | null;
  class_id: string | null;
  audience: AnnounceAudience[];
  title: string;
  body: string;
  status: AnnouncementStatus;
  send_at: Num;
  published_at: Num | null;
  cancelled_at: Num | null;
  recipients: Num;
  created_by: string;
  created_at: Num;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const ANNOUNCEMENT =
  'id, tenant_id, scope, unit_id, class_id, audience, title, body, status, send_at, published_at, cancelled_at, recipients, created_by, created_at, updated_by, updated_at, revision';
const announcementOf = (r: AnnouncementRow): Announcement =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    scope: r.scope,
    unitId: r.unit_id,
    classId: r.class_id,
    audience: r.audience,
    title: r.title,
    body: r.body,
    status: r.status,
    sendAt: Number(r.send_at),
    publishedAt: num(r.published_at),
    cancelledAt: num(r.cancelled_at),
    recipients: Number(r.recipients),
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface ConversationRow {
  id: string;
  tenant_id: string;
  party_a: string;
  party_b: string;
  minor_id: string | null;
  class_id: string | null;
  created_by: string;
  created_at: Num;
  last_message_at: Num;
  revision: Num;
}
const CONVERSATION = 'id, tenant_id, party_a, party_b, minor_id, class_id, created_by, created_at, last_message_at, revision';
const conversationOf = (r: ConversationRow): Conversation =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    partyA: r.party_a,
    partyB: r.party_b,
    minorId: r.minor_id,
    classId: r.class_id,
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    lastMessageAt: Number(r.last_message_at),
    revision: Number(r.revision),
  });

interface MessageRow {
  id: string;
  tenant_id: string;
  conversation_id: string;
  author_id: string;
  body: string;
  created_at: Num;
}
const MESSAGE = 'id, tenant_id, conversation_id, author_id, body, created_at';
const messageOf = (r: MessageRow): Message =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    conversationId: r.conversation_id,
    authorId: r.author_id,
    body: r.body,
    createdAt: Number(r.created_at),
  });

export function pgMessagingStore(tx: SqlClient): MessagingStore {
  return {
    async addAnnouncement(a) {
      await tx.query(
        `insert into inst.announcements (${ANNOUNCEMENT})
         values ($1, $2, $3, $4, $5, $6::text[], $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
        [
          a.id,
          a.tenantId,
          a.scope,
          a.unitId,
          a.classId,
          a.audience,
          a.title,
          a.body,
          a.status,
          a.sendAt,
          a.publishedAt,
          a.cancelledAt,
          a.recipients,
          a.createdBy,
          a.createdAt,
          a.updatedBy,
          a.updatedAt,
          a.revision,
        ],
      );
    },
    async announcement(tenantId, id) {
      const rows = await tx.query<AnnouncementRow>(`select ${ANNOUNCEMENT} from inst.announcements where tenant_id = $1 and id = $2`, [
        tenantId,
        id,
      ]);
      return rows[0] ? announcementOf(rows[0]) : null;
    },
    async announcements(tenantId, q) {
      const both = q.received === undefined && q.managed === undefined;
      // managed: the rows the person may change (the update policy's own rule, asked through the same functions)
      const rows = await tx.query<AnnouncementRow>(
        `select ${ANNOUNCEMENT} from inst.announcements a
          where a.tenant_id = $1
            and ($2::boolean
                 or ($3::boolean and inst.person_announced_to(a.tenant_id, a.id))
                 or ($4::boolean and (a.created_by = inst.current_person()
                                      or inst.person_holds(a.tenant_id, array['owner', 'admin'])
                                      or inst.person_may_in_unit(a.tenant_id, a.unit_id, 'announcement.publish')
                                      or inst.person_in_class(a.tenant_id, a.class_id, true))))
            and ($5::bigint is null or a.send_at < $5 or (a.send_at = $5 and a.id < $6))
          order by a.send_at desc, a.id desc limit $7`,
        [tenantId, both, q.received === true, q.managed === true, q.before?.at ?? null, q.before?.id ?? '', q.limit],
      );
      return rows.map(announcementOf);
    },
    async saveAnnouncement(a, expected) {
      const rows = await tx.query<{ id: string }>(
        `update inst.announcements set scope = $3, unit_id = $4, class_id = $5, audience = $6::text[], title = $7, body = $8,
                status = $9, send_at = $10, published_at = $11, cancelled_at = $12, recipients = $13, updated_by = $14,
                updated_at = $15, revision = $16
          where tenant_id = $1 and id = $2 and revision = $17 returning id`,
        [
          a.tenantId,
          a.id,
          a.scope,
          a.unitId,
          a.classId,
          a.audience,
          a.title,
          a.body,
          a.status,
          a.sendAt,
          a.publishedAt,
          a.cancelledAt,
          a.recipients,
          a.updatedBy,
          a.updatedAt,
          a.revision,
          expected,
        ],
      );
      return rows.length === 1;
    },
    async audience(t, max) {
      const rows = await tx.query<{ a: Audience | null }>('select inst.comm_audience($1, $2, $3, $4, $5::text[], $6) as a', [
        t.tenantId,
        t.scope,
        t.unitId,
        t.classId,
        t.audience,
        max,
      ]);
      const a = rows[0]?.a ?? null;
      if (!a) throw new Error('row-level security refuses an audience');
      return a;
    },
    async addRecipients(tenantId, announcementId, personIds, publishedBy) {
      if (!personIds.length) return;
      await tx.query(
        `insert into inst.announcement_recipients (announcement_id, tenant_id, person_id, published_by)
         select $1, $2, p, $4 from unnest($3::text[]) as p on conflict do nothing`,
        [announcementId, tenantId, [...new Set(personIds)], publishedBy],
      );
    },

    async pairFacts(tenantId, otherId, today) {
      const rows = await tx.query<{ f: PairFacts }>('select inst.comm_pair_facts($1, $2, $3::date) as f', [tenantId, otherId, today]);
      const f = rows[0]?.f;
      if (!f) throw new Error('no pair facts');
      return f;
    },
    async conversationOf(tenantId, a, b) {
      const [x, y] = a < b ? [a, b] : [b, a];
      const rows = await tx.query<ConversationRow>(
        `select ${CONVERSATION} from inst.conversations where tenant_id = $1 and ((party_a = $2 and party_b = $3) or (party_a = $3 and party_b = $2))`,
        [tenantId, x, y],
      );
      return rows[0] ? conversationOf(rows[0]) : null;
    },
    async conversation(tenantId, id) {
      const rows = await tx.query<ConversationRow>(`select ${CONVERSATION} from inst.conversations where tenant_id = $1 and id = $2`, [
        tenantId,
        id,
      ]);
      return rows[0] ? conversationOf(rows[0]) : null;
    },
    async conversations(tenantId, q) {
      const rows = await tx.query<ConversationRow>(
        `select ${CONVERSATION} from inst.conversations
          where tenant_id = $1 and ($2::bigint is null or last_message_at < $2 or (last_message_at = $2 and id < $3))
          order by last_message_at desc, id desc limit $4`,
        [tenantId, q.before?.at ?? null, q.before?.id ?? '', q.limit],
      );
      return rows.map(conversationOf);
    },
    async addConversation(c) {
      const rows = await tx.query<{ id: string }>(
        `insert into inst.conversations (${CONVERSATION}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         on conflict (tenant_id, party_a, party_b) do nothing returning id`,
        [c.id, c.tenantId, c.partyA, c.partyB, c.minorId, c.classId, c.createdBy, c.createdAt, c.lastMessageAt, c.revision],
      );
      return rows.length === 1;
    },
    async saveConversation(c, expected) {
      const rows = await tx.query<{ id: string }>(
        `update inst.conversations set minor_id = $3, last_message_at = $4, revision = $5
          where tenant_id = $1 and id = $2 and revision = $6 returning id`,
        [c.tenantId, c.id, c.minorId, c.lastMessageAt, c.revision, expected],
      );
      return rows.length === 1;
    },
    async addMessage(m) {
      await tx.query(`insert into inst.conversation_messages (${MESSAGE}) values ($1, $2, $3, $4, $5, $6)`, [
        m.id,
        m.tenantId,
        m.conversationId,
        m.authorId,
        m.body,
        m.createdAt,
      ]);
    },
    async messages(tenantId, conversationId, q) {
      const rows = await tx.query<MessageRow>(
        `select ${MESSAGE} from inst.conversation_messages
          where tenant_id = $1 and conversation_id = $2 and ($3::bigint is null or created_at < $3 or (created_at = $3 and id < $4))
          order by created_at desc, id desc limit $5`,
        [tenantId, conversationId, q.before?.at ?? null, q.before?.id ?? '', q.limit],
      );
      return rows.map(messageOf);
    },
    async sentSince(tenantId, since) {
      const rows = await tx.query<{ n: Num }>(
        `select count(*) as n from inst.conversation_messages
          where tenant_id = $1 and author_id = inst.current_person() and created_at >= $2`,
        [tenantId, since],
      );
      return Number(rows[0]?.n ?? 0);
    },
    async authors(tenantId, conversationId) {
      const rows = await tx.query<{ a: string }>(
        'select distinct author_id as a from inst.conversation_messages where tenant_id = $1 and conversation_id = $2',
        [tenantId, conversationId],
      );
      return rows.map(r => r.a);
    },
    async readMarks(tenantId, ids) {
      const rows = await tx.query<{ c: string; at: Num }>(
        `select conversation_id as c, read_at as at from inst.conversation_reads
          where tenant_id = $1 and person_id = inst.current_person() and conversation_id = any($2::text[])`,
        [tenantId, [...ids]],
      );
      return new Map(rows.map(r => [r.c, Number(r.at)]));
    },
    async unread(tenantId, ids) {
      const rows = await tx.query<{ c: string; n: Num }>(
        `select k.c, (select count(*) from inst.conversation_messages m
                       where m.tenant_id = $1 and m.conversation_id = k.c and m.author_id <> inst.current_person()
                         and m.created_at > coalesce((select r.read_at from inst.conversation_reads r
                                                       where r.conversation_id = k.c and r.person_id = inst.current_person()), -1)) as n
           from unnest($2::text[]) as k(c)`,
        [tenantId, [...ids]],
      );
      return new Map(rows.map(r => [r.c, Number(r.n)]));
    },
    async markRead(tenantId, conversationId, at) {
      await tx.query(
        `insert into inst.conversation_reads (conversation_id, tenant_id, person_id, read_at)
         values ($1, $2, inst.current_person(), $3)
         on conflict (conversation_id, person_id) do update set read_at = greatest(inst.conversation_reads.read_at, excluded.read_at)`,
        [conversationId, tenantId, at],
      );
    },

    async rules(tenantId) {
      const rows = await tx.query<{
        tenant_id: string;
        learners_may_message_learners: boolean;
        learners_may_start: boolean;
        minor_contact: MinorContact;
        updated_by: string;
        updated_at: Num;
        revision: Num;
      }>(
        `select tenant_id, learners_may_message_learners, learners_may_start, minor_contact, updated_by, updated_at, revision
           from inst.messaging_rules where tenant_id = $1`,
        [tenantId],
      );
      const r = rows[0];
      return r
        ? Object.freeze({
            tenantId: r.tenant_id,
            learnersMayMessageLearners: r.learners_may_message_learners,
            learnersMayStart: r.learners_may_start,
            minorContact: r.minor_contact,
            updatedBy: r.updated_by,
            updatedAt: Number(r.updated_at),
            revision: Number(r.revision),
          } satisfies MessagingRules)
        : null;
    },
    async saveRules(r, expected) {
      if (expected === 0) {
        const rows = await tx.query<{ t: string }>(
          `insert into inst.messaging_rules (tenant_id, learners_may_message_learners, learners_may_start, minor_contact, updated_by, updated_at, revision)
           select $1, $2, $3, $4, $5, $6, $7 where inst.person_holds($1, array['owner', 'admin'])
           on conflict (tenant_id) do nothing returning tenant_id as t`,
          [r.tenantId, r.learnersMayMessageLearners, r.learnersMayStart, r.minorContact, r.updatedBy, r.updatedAt, r.revision],
        );
        return rows.length === 1;
      }
      const rows = await tx.query<{ t: string }>(
        `update inst.messaging_rules set learners_may_message_learners = $2, learners_may_start = $3, minor_contact = $4,
                updated_by = $5, updated_at = $6, revision = $7
          where tenant_id = $1 and revision = $8 returning tenant_id as t`,
        [r.tenantId, r.learnersMayMessageLearners, r.learnersMayStart, r.minorContact, r.updatedBy, r.updatedAt, r.revision, expected],
      );
      return rows.length === 1;
    },
    async guardianRules(tenantId) {
      const rows = await tx.query<{
        guardian_id: string;
        ward_id: string;
        staff_contact: GuardianContact;
        peers: boolean;
        sees: boolean;
        updated_at: Num;
      }>(
        `select guardian_id, ward_id, staff_contact, peers, sees, updated_at from inst.guardian_messaging_rules
          where tenant_id = $1 and guardian_id = inst.current_person() order by ward_id`,
        [tenantId],
      );
      return rows.map((r): GuardianRules => ({
        tenantId,
        guardianId: r.guardian_id,
        wardId: r.ward_id,
        staffContact: r.staff_contact,
        peers: r.peers,
        sees: r.sees,
        updatedAt: Number(r.updated_at),
      }));
    },
    async setGuardianRules(r) {
      await tx.query(
        `insert into inst.guardian_messaging_rules (tenant_id, guardian_id, ward_id, staff_contact, peers, sees, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (tenant_id, guardian_id, ward_id) do update
           set staff_contact = excluded.staff_contact, peers = excluded.peers, sees = excluded.sees, updated_at = excluded.updated_at`,
        [r.tenantId, r.guardianId, r.wardId, r.staffContact, r.peers, r.sees, r.updatedAt],
      );
    },
  };
}

/** The worker's scheduled announcements (inst.comm_due_announcements, inst.comm_announcement_failed), outside any person's unit of work. */
export function pgDueAnnouncements(sql: SqlClient): DueAnnouncements {
  return {
    async due(now, limit) {
      const rows = await sql.query<{ tenant_id: string; id: string; created_by: string; attempts: number | string }>(
        'select tenant_id, id, created_by, attempts from inst.comm_due_announcements($1, $2)',
        [now, limit],
      );
      return rows.map(r => ({ tenantId: r.tenant_id, id: r.id, createdBy: r.created_by, attempts: Number(r.attempts) }));
    },
    async retry(tenantId, id, at, retryAt) {
      await sql.query('select inst.comm_announcement_retry($1, $2, $3, $4)', [tenantId, id, at, retryAt]);
    },
    async failed(tenantId, id, at) {
      await sql.query('select inst.comm_announcement_failed($1, $2, $3)', [tenantId, id, at]);
    },
  };
}
