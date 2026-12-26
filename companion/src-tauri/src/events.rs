//! Events for the page (`GET /v1/events?after=`, plan §1e): a ring of the last `EVENTS_KEPT`, each seen only by the account it
//! concerns (or by every paired account, for the program bridges and updates).
use std::collections::VecDeque;
use std::sync::Mutex;

use crate::limits::{EVENTS_KEPT, EVENTS_PAGE};
use crate::shapes::{Event, EventBody};

/// Who may see an event: one account (origin + account tag), or every paired page.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Audience {
    Account { origin: String, account_tag: String },
    All,
}

pub struct EventLog {
    inner: Mutex<(u64, VecDeque<(Audience, Event)>)>,
}

impl Default for EventLog {
    fn default() -> Self {
        Self::new()
    }
}

impl EventLog {
    pub fn new() -> Self {
        Self { inner: Mutex::new((0, VecDeque::new())) }
    }

    pub fn push(&self, to: Audience, body: EventBody, at: u64) -> u64 {
        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        g.0 += 1;
        let seq = g.0;
        g.1.push_back((to, body.event(seq, at)));
        while g.1.len() > EVENTS_KEPT {
            g.1.pop_front();
        }
        seq
    }

    /// The events after `after` this account may see (at most a page), and the `after` for next time. An `after` from an
    /// earlier run of the Companion (larger than any seq) gives the current end, so the page catches up.
    pub fn since(&self, after: u64, origin: &str, account_tag: &str) -> (Vec<Event>, u64) {
        let g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let mut out = Vec::new();
        let mut next = after.min(g.0);
        for (to, e) in g.1.iter().filter(|(_, e)| e.seq > after) {
            let mine = match to {
                Audience::All => true,
                Audience::Account { origin: o, account_tag: a } => o == origin && a == account_tag,
            };
            if mine {
                if out.len() >= EVENTS_PAGE {
                    return (out, next);
                }
                out.push(e.clone());
            }
            next = e.seq;
        }
        (out, g.0)
    }

    pub fn last(&self) -> u64 {
        self.inner.lock().unwrap_or_else(|e| e.into_inner()).0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shapes::{BridgeState, ProgramId};

    fn acct(o: &str) -> Audience {
        Audience::Account { origin: o.into(), account_tag: "tag".into() }
    }

    #[test]
    fn each_account_sees_its_own_and_the_shared() {
        let l = EventLog::new();
        l.push(acct("a"), EventBody::Unpaired, 1);
        l.push(acct("b"), EventBody::Unpaired, 2);
        l.push(Audience::All, EventBody::Bridge { program: ProgramId::Fusion, state: BridgeState::Connected }, 3);
        let (e, next) = l.since(0, "a", "tag");
        assert_eq!(e.iter().map(|e| e.seq).collect::<Vec<_>>(), vec![1, 3]);
        assert_eq!(next, 3);
        let (e, next) = l.since(next, "a", "tag");
        assert!(e.is_empty());
        assert_eq!(next, 3);
        let (e, _) = l.since(0, "a", "other");
        assert_eq!(e.len(), 1);
    }

    #[test]
    fn ring_keeps_the_last() {
        let l = EventLog::new();
        for i in 0..(EVENTS_KEPT as u64 + 10) {
            l.push(Audience::All, EventBody::Update { version: i.to_string() }, i);
        }
        let (e, _) = l.since(0, "a", "t");
        assert_eq!(e.first().unwrap().seq, 11);
        assert_eq!(e.len(), EVENTS_PAGE);
    }
}
