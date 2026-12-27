# Σχέδιο υλοποίησης: ιδρύματα, πράκτορες μάθησης και επιμόρφωση

> Παράγεται από το `docs/plan/institutions.plan.json` με `python3 tools/plan_render.py`. Μην το αλλάζεις με το χέρι: άλλαξε το JSON και ξανατρέξε. Το `tests/plan_institutions.py` ελέγχει τον γράφο, την κάλυψη και ότι το αρχείο είναι ενημερωμένο.

Πηγές: [λειτουργίες](https://claude.ai/artifact/4PmoLemHWtjkt8exffesC2) (κλειδωμένο), [20 άξονες](https://claude.ai/artifact/83DZKQs6T8N3YNvjxaHQuD) (κλειδωμένο), [έλεγχος παιδαγωγικής](https://claude.ai/artifact/Q2WMaBwWe2MooWMk1xYNRq) (κλειδωμένο), [αρχιτεκτονική](https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), [λεπτομέρειες ανά λειτουργία](https://claude.ai/artifact/PVJcrcD7nL1Gd9E4tdHSC1), [κατάλογος συμβολαίων](https://claude.ai/artifact/UzXKPidAQnaT9NZh8Gxt7t).

Σύνολο: 85 εργασίες σε 27 πακέτα και 7 φάσεις, 127 κωδικοί λειτουργιών, 463 λειτουργίες API/MCP, 277 γεγονότα. Κατάσταση: approved.

## Κανόνες

- **ready**: Μια εργασία είναι έτοιμη όταν status == planned, κάθε depends_on έχει status done και κάθε απόφαση του open_decisions που τη μπλοκάρει έχει status decided.
- **done**: Περνά το gate_fixture, τα acceptance, npm run typecheck && npm run lint && npm run test:unit && npm run build, και ό,τι αλλάζει σε οθόνη περνά tests/a11y.js, τον έλεγχο 320px και έχει κείμενα σε en, el, ru, de, fr.
- **contracts**: Κάθε λειτουργία μπαίνει πρώτα στο μητρώο λειτουργιών· κάθε command εκπέμπει ≥1 γεγονός· νέα port μέθοδος υλοποιείται σε κάθε adapter και περνά τα contract tests.
- **adr**: Κάθε απόφαση γράφεται ως ADR στο ίδιο PR· όταν αλλάζει, αλλάζει και το ADR.
- **phase**: Κάθε φάση βγαίνει σε δικά της PR και αφήνει την εφαρμογή λειτουργική· κανένα υπάρχον πακέτο ή υλικό δεν χάνεται.
- **compliance**: Κάθε εργασία που αγγίζει λειτουργία υψηλού κινδύνου (Παράρτημα III σημείο 3) ενημερώνει τον τεχνικό φάκελο πριν κλείσει.

## Φάσεις

| Φάση | Τίτλος | Εργασίες | Βάρος | Σημείωση |
| --- | --- | --- | --- | --- |
| 1 | Σήματα και μοντέλο μαθητή | 26 | 71 | Στη συσκευή· χωρίς νέο backend. |
| 2 | Ιδιαίτερος και μικρή τάξη | 25 | 62 | Πρώτο backend: noema-api, noema-worker, tenants, RLS. |
| 3 | Επιμόρφωση, βάση | 7 | 20 | Κατάλογος παιδαγωγικής από το lil_greekling, σχέδιο μαθήματος. |
| 4 | Σχολείο | 18 | 47 | Ιεραρχία, SSO, εξετάσεις, ανακοινώσεις, φόρτος. |
| 5 | Πανεπιστήμιο | 6 | 16 | Προγράμματα, ECTS, αποφοίτηση, OB3/VC, LTI. |
| 6 | Προχωρημένη επιμόρφωση | 2 | 7 | Εικονική τάξη, αναστοχασμός, σύμβουλος. |
| 7 | Συμμόρφωση | 1 | 2 | Παράλληλα από τη φάση 1· η πύλη X1-GATE κλείνει πριν το πρώτο ίδρυμα (UI-2 την προαπαιτεί), ο πλήρης φάκελος πριν τις 2/12/2027. |

## Γράφος εξαρτήσεων πακέτων

```mermaid
flowchart LR
  F0["F0 Θεμέλια συμβολαίων"]
  F1["F1 Γεγονότα"]
  F2["F2 Ρυθμίσεις, flags, plugins"]
  X1["X1 Συμμόρφωση"]
  L1["L1 Attempt v2 και σήματα"]
  L2["L2 Μοντέλο και πράκτορες μαθητή"]
  LX["LX Εμπειρία και μαθησιακοί βρόχοι"]
  UI["UI Οθόνες"]
  F3["F3 Παρατηρησιμότητα"]
  P0["P0 noema-api και noema-worker"]
  I1["I1 Identity & Access"]
  O1["O1 Οργάνωση"]
  E1["E1 Εγγραφές και κοινή προβολή"]
  C4["C4 Τάξη"]
  TH1["TH1 Επικοινωνία"]
  A1["A1 Εργασίες"]
  T1["T1 Ιδιαίτερος"]
  G1["G1 Βαθμολόγιο"]
  PD1["PD1 Κατάλογος παιδαγωγικής"]
  PD2["PD2 Σχεδιασμός με παιδαγωγική"]
  TD0["TD0 Επιμόρφωση, βάση"]
  S1["S1 Σχολείο"]
  D1["D1 Ύλη και πρόγραμμα"]
  L4["L4 Ημερολόγιο"]
  U1["U1 Πανεπιστήμιο"]
  C1["C1 Διαπιστευτήρια"]
  TD1["TD1 Προχωρημένη επιμόρφωση"]
  A1 --> G1
  A1 --> S1
  A1 --> UI
  C1 --> UI
  C4 --> A1
  C4 --> D1
  C4 --> LX
  C4 --> S1
  D1 --> L4
  E1 --> A1
  E1 --> C4
  E1 --> LX
  E1 --> S1
  E1 --> T1
  E1 --> TH1
  E1 --> UI
  E1 --> X1
  F0 --> F1
  F0 --> F2
  F0 --> F3
  F0 --> L1
  F0 --> P0
  F0 --> PD1
  F1 --> E1
  F1 --> L1
  F1 --> P0
  F1 --> TH1
  F1 --> X1
  F2 --> L1
  F2 --> L2
  F2 --> LX
  F3 --> P0
  G1 --> S1
  G1 --> UI
  I1 --> E1
  I1 --> O1
  I1 --> S1
  I1 --> X1
  L1 --> E1
  L1 --> L2
  L1 --> LX
  L2 --> LX
  L2 --> PD2
  L2 --> S1
  L2 --> TD1
  L4 --> UI
  LX --> UI
  O1 --> E1
  O1 --> S1
  P0 --> I1
  P0 --> LX
  P0 --> U1
  PD1 --> PD2
  PD1 --> TD0
  PD2 --> LX
  PD2 --> S1
  PD2 --> TD1
  PD2 --> U1
  PD2 --> UI
  S1 --> D1
  S1 --> LX
  S1 --> TH1
  S1 --> U1
  S1 --> UI
  T1 --> S1
  T1 --> UI
  TD0 --> LX
  TD0 --> TD1
  TD0 --> UI
  TD1 --> UI
  TH1 --> S1
  TH1 --> T1
  TH1 --> UI
  U1 --> C1
  U1 --> UI
  UI --> X1
  X1 --> I1
  X1 --> L2
  X1 --> LX
  X1 --> UI
```

## Γράφος εξαρτήσεων εργασιών

Οι εργασίες του κρίσιμου μονοπατιού έχουν έντονο περίγραμμα.

```mermaid
flowchart TB
  subgraph PH1["Φάση 1: Σήματα και μοντέλο μαθητή"]
    F0_ADR["F0-ADR<br/>ADR 010–028 και οδηγός μοτίβων"]
    F0_OPS["F0-OPS<br/>Μητρώο λειτουργιών (OperationDescriptor)"]
    F0_RES["F0-RES<br/>Περίβλημα αποτελέσματος και κατάλογος σφαλμάτων"]
    F1_EVT["F1-EVT<br/>Γεγονότα: φάκελος CloudEvents και schemas"]
    F2_SET["F2-SET<br/>Μητρώο ρυθμίσεων, flags, rollout modes"]
    F0_GEN["F0-GEN<br/>Γεννήτριες OpenAPI 3.2, MCP, SDK TS, docs"]
    F2_PLG["F2-PLG<br/>Plugin kinds και sandbox"]
    X1_REC["X1-REC<br/>Εγγραφές αποφάσεων πρακτόρων στη συσκευή (AI Act)"]
    L1_ATT["L1-ATT<br/>Attempt v2 και ημερολόγιο σημάτων"]
    X1_FILE["X1-FILE<br/>Τεχνικός φάκελος και DPIA ανά λειτουργία"]
    L2_MOD["L2-MOD<br/>Μοντέλο μαθητή L0–L4"]
    LX_ERR["LX-ERR<br/>Οντολογία λαθών, ετικέτες περιεχομένου, βιβλιοθήκη παρανοήσεων"]
    LX_EVD["LX-EVD<br/>Τεκμήρια με συνθήκη παρατήρησης"]
    L2_AGT["L2-AGT<br/>Πράκτορες μαθητή: blackboard, κυβερνήτης, κατάλογος ενεργειών"]
    LX_DIAG["LX-DIAG<br/>Ιχνηλάτης υποθέσεων, διακριτικές δοκιμές, εντοπισμός κενού, κλείσιμο"]
    LX_META["LX-META<br/>Πρόγραμμα μεταγνώσης, βαθμονόμηση, τρόποι μελέτης, χρονολόγιο"]
    LX_REM["LX-REM<br/>Βιβλιοθήκη αποκατάστασης και τεχνικές αντιπαραβολής"]
    L2_EVAL["L2-EVAL<br/>Αξιολόγηση πρακτόρων και βρόχος αποτελέσματος"]
    LX_FB["LX-FB<br/>Συνθέτης ανατροφοδότησης και αυτοεξήγηση"]
    LX_MCP["LX-MCP<br/>Εργαλεία MCP μάθησης και Claude ως καθρέφτης"]
    LX_PED0["LX-PED0<br/>Παιδαγωγική πολιτική αυτομελέτης (πρότυπο «Αυτομελέτη noema»)"]
    LX_PROG["LX-PROG<br/>Πρόοδος μαθητή, κριτήρια κατάκτησης, διαφάνεια"]
    LX_SESS["LX-SESS<br/>Συνθέτης συνεδρίας, γιατί αυτό, κατάσταση ανά πλαίσιο"]
    LX_WELL["LX-WELL<br/>Κατάσταση κόπωσης και βαρεμάρας, προϋπολογισμός παρεμβάσεων, κίνητρο"]
    LX_OUT["LX-OUT<br/>Αξιολόγηση παρεμβάσεων και ανατροφοδότησης"]
    LX_UI1["LX-UI1<br/>Οθόνες φάσης 1: συνεδρία, ανατροφοδότηση, πρόοδος, μεταγνώση, ήσυχο πάνελ"]
  end
  subgraph PH2["Φάση 2: Ιδιαίτερος και μικρή τάξη"]
    F3_OBS["F3-OBS<br/>Παρατηρησιμότητα: OpenTelemetry και SLO"]
    F1_DSP["F1-DSP<br/>Server outbox, inbox, dispatcher με pgmq"]
    P0_API["P0-API<br/>noema-api: composition root HTTP + MCP"]
    I1_TEN["I1-TEN<br/>Tenants, memberships και RLS"]
    P0_HOOK["P0-HOOK<br/>Webhooks (Standard Webhooks)"]
    P0_WRK["P0-WRK<br/>noema-worker: jobs, dispatcher, πράκτορες ιδρύματος"]
    I1_AUTHZ["I1-AUTHZ<br/>authorize(): RBAC + ReBAC + ABAC και παραγόμενη RLS"]
    O1_ORG["O1-ORG<br/>Οργάνωση ενός επιπέδου"]
    P0_DEP["P0-DEP<br/>Helm charts και CI deploy στο cluster"]
    X1_AUD["X1-AUD<br/>Αρχείο ενεργειών με αλυσίδα hash και ουρές εποπτείας"]
    E1_INV["E1-INV<br/>Προσκλήσεις και εγγραφή σε τμήμα"]
    I1_CONS["I1-CONS<br/>Συναίνεση γονέα και DPA"]
    M2_RET["M2-RET<br/>Διατήρηση, εξαγωγή και διαγραφή δεδομένων"]
    C4_SPACE["C4-SPACE<br/>Χώρος τάξης"]
    E1_SHARE["E1-SHARE<br/>Κοινή προβολή ανά εγγραφή (share contract)"]
    TH1_NOT["TH1-NOT<br/>Ειδοποιήσεις (υποδομή)"]
    A1_ASG["A1-ASG<br/>Εργασίες, υποβολές, ρουμπρίκες, ομαδικές"]
    LX_CLASS["LX-CLASS<br/>Εικόνα τάξης, παρατηρήσεις, αντίθετο τεκμήριο, διαφωνία"]
    LX_QUAL["LX-QUAL<br/>Ποιότητα περιεχομένου από τα λάθη"]
    T1_TUT["T1-TUT<br/>Ιδιαίτερος: πελάτες, κρατήσεις, χρεώσεις, αναφορά γονέα"]
    X1_GATE["X1-GATE<br/>Πύλη συμμόρφωσης πριν από το πρώτο ίδρυμα"]
    A1_BOARD["A1-BOARD<br/>Πίνακας εκκρεμοτήτων"]
    G1_BOOK["G1-BOOK<br/>Βαθμολόγιο, κλίμακες, πρόοδος στόχων"]
    G1_DASH["G1-DASH<br/>Πίνακες ελέγχου ανά ρόλο"]
    UI_2["UI-2<br/>Οθόνες φάσης 2 (ιδιαίτερος, τάξη, εργασίες, βαθμολόγιο)"]
  end
  subgraph PH3["Φάση 3: Επιμόρφωση, βάση"]
    PD1_CAT["PD1-CAT<br/>Κατάλογος παιδαγωγικής (εισαγωγή από lil_greekling)"]
    PD2_PLAN["PD2-PLAN<br/>Σχέδιο μαθήματος με παιδαγωγική και έλεγχοι διαστάσεων"]
    TD0_BASE["TD0-BASE<br/>Επιμόρφωση: πρόβα, σύντομες προσομοιώσεις, πρόοδος"]
    PD2_AI["PD2-AI<br/>Πρόχειρο με AI (review)"]
    LX_PED["LX-PED<br/>Παιδαγωγική στο runtime με εκπαιδευτικό και προβλέψεις εκπαιδευτικού"]
    LX_TDX["LX-TDX<br/>Από την τάξη στην επιμόρφωση και διαγνωστική ικανότητα"]
    UI_3["UI-3<br/>Οθόνες φάσης 3"]
  end
  subgraph PH4["Φάση 4: Σχολείο"]
    S1_HIER["S1-HIER<br/>Ιεραρχία, ρόλοι ανά μονάδα, ημερολόγιο, branding, πόροι"]
    S1_ENR["S1-ENR<br/>Αιτήσεις, κύκλος ζωής εγγραφής, φάκελος μαθητή"]
    S1_LIB["S1-LIB<br/>Βιβλιοθήκη ιδρύματος και πρότυπα μαθημάτων"]
    S1_SSO["S1-SSO<br/>SSO, παιδικοί κωδικοί, εισαγωγή μαθητών"]
    D1_SYL["D1-SYL<br/>Ύλη με ημερομηνίες, προγραμματισμένη δημοσίευση, ωρολόγιο"]
    S1_CLS["S1-CLS<br/>Ομάδες, live, παρουσίες, video"]
    TH1_COMM["TH1-COMM<br/>Ανακοινώσεις και μηνύματα"]
    L4_ICS["L4-ICS<br/>Ημερολόγιο ICS"]
    S1_ASG["S1-ASG<br/>Φόρτος ανάμεσα στα μαθήματα και αυθεντικότητα"]
    S1_ASM["S1-ASM<br/>Εξετάσεις: τράπεζα, blueprint, παραλλαγές, διευκολύνσεις"]
    S1_OFF["S1-OFF<br/>Ώρες γραφείου και δημόσιο προφίλ"]
    LX_EXAM["LX-EXAM<br/>Διάγνωση μετά την οριστικοποίηση"]
    S1_MARK["S1-MARK<br/>Βαθμολόγηση, τυφλή διόρθωση, ενστάσεις, ανάλυση θεμάτων"]
    S1_GRD["S1-GRD<br/>Πρώιμη ειδοποίηση, αναφορές προόδου, κανονικοποίηση, portfolio"]
    S1_REP["S1-REP<br/>Αναφορές ιδρύματος, φόρτος καθηγητών, αξιολόγηση μαθημάτων, εξαγωγές"]
    LX_INST["LX-INST<br/>Συγκεντρωτικά μάθησης ιδρύματος"]
    S1_LRS["S1-LRS<br/>LRS και ευεξία"]
    UI_4["UI-4<br/>Οθόνες φάσης 4"]
  end
  subgraph PH5["Φάση 5: Πανεπιστήμιο"]
    U1_LTI["U1-LTI<br/>LTI 1.3 Advantage"]
    U1_PROG["U1-PROG<br/>Προγράμματα, ECTS, δηλώσεις, CASE"]
    U1_GRAD["U1-GRAD<br/>Κανόνες αποφοίτησης, audit, what-if, transcript"]
    C1_CRED["C1-CRED<br/>Πιστοποιητικά, OB3, VC 2.0, OID4VCI, ανάκληση"]
    U1_QA["U1-QA<br/>Εξαγωγή διασφάλισης ποιότητας"]
    UI_5["UI-5<br/>Οθόνες φάσης 5"]
  end
  subgraph PH6["Φάση 6: Προχωρημένη επιμόρφωση"]
    TD1_SIM["TD1-SIM<br/>Προχωρημένη επιμόρφωση: τάξη, αναστοχασμός, σύμβουλος, κοινότητα"]
    UI_6["UI-6<br/>Οθόνες φάσης 6"]
  end
  subgraph PH7["Φάση 7: Συμμόρφωση"]
    X1_CONF["X1-CONF<br/>Αξιολόγηση συμμόρφωσης και παρακολούθηση μετά τη διάθεση"]
  end
  F0_ADR --> F0_OPS
  F0_OPS --> F0_RES
  F0_OPS --> F1_EVT
  F0_OPS --> F2_SET
  F0_OPS --> F0_GEN
  F0_RES --> F0_GEN
  F2_SET --> F2_PLG
  F0_OPS --> F2_PLG
  F1_EVT --> X1_REC
  F0_OPS --> L1_ATT
  F1_EVT --> L1_ATT
  F2_PLG --> L1_ATT
  X1_REC --> X1_FILE
  L1_ATT --> L2_MOD
  F2_SET --> L2_MOD
  L1_ATT --> LX_ERR
  L1_ATT --> LX_EVD
  L2_MOD --> L2_AGT
  X1_REC --> L2_AGT
  LX_EVD --> LX_DIAG
  LX_ERR --> LX_DIAG
  L2_MOD --> LX_DIAG
  L2_MOD --> LX_META
  LX_EVD --> LX_META
  LX_ERR --> LX_REM
  L2_AGT --> L2_EVAL
  LX_EVD --> LX_FB
  LX_REM --> LX_FB
  LX_DIAG --> LX_MCP
  LX_META --> LX_MCP
  X1_REC --> LX_MCP
  L2_AGT --> LX_PED0
  F2_SET --> LX_PED0
  LX_DIAG --> LX_PROG
  LX_META --> LX_PROG
  L2_AGT --> LX_SESS
  LX_DIAG --> LX_SESS
  L2_AGT --> LX_WELL
  L2_EVAL --> LX_OUT
  LX_FB --> LX_OUT
  LX_SESS --> LX_UI1
  LX_FB --> LX_UI1
  LX_PROG --> LX_UI1
  LX_META --> LX_UI1
  LX_WELL --> LX_UI1
  F0_OPS --> F3_OBS
  F1_EVT --> F1_DSP
  F0_GEN --> P0_API
  F1_DSP --> P0_API
  F3_OBS --> P0_API
  P0_API --> I1_TEN
  F1_DSP --> P0_HOOK
  P0_API --> P0_HOOK
  P0_API --> P0_WRK
  I1_TEN --> I1_AUTHZ
  I1_TEN --> O1_ORG
  P0_API --> P0_DEP
  P0_WRK --> P0_DEP
  F1_DSP --> X1_AUD
  I1_TEN --> X1_AUD
  I1_AUTHZ --> E1_INV
  O1_ORG --> E1_INV
  F1_DSP --> E1_INV
  I1_TEN --> I1_CONS
  X1_AUD --> I1_CONS
  I1_TEN --> M2_RET
  X1_AUD --> M2_RET
  E1_INV --> C4_SPACE
  E1_INV --> E1_SHARE
  L1_ATT --> E1_SHARE
  E1_INV --> TH1_NOT
  F1_DSP --> TH1_NOT
  E1_INV --> A1_ASG
  C4_SPACE --> A1_ASG
  C4_SPACE --> LX_CLASS
  E1_SHARE --> LX_CLASS
  LX_DIAG --> LX_CLASS
  P0_API --> LX_CLASS
  E1_SHARE --> LX_QUAL
  LX_ERR --> LX_QUAL
  P0_WRK --> LX_QUAL
  E1_INV --> T1_TUT
  TH1_NOT --> T1_TUT
  A1_ASG --> A1_BOARD
  A1_ASG --> G1_BOOK
  G1_BOOK --> G1_DASH
  A1_BOARD --> G1_DASH
  T1_TUT --> UI_2
  A1_BOARD --> UI_2
  G1_DASH --> UI_2
  TH1_NOT --> UI_2
  E1_SHARE --> UI_2
  X1_GATE --> UI_2
  LX_CLASS --> UI_2
  LX_QUAL --> UI_2
  F0_OPS --> PD1_CAT
  PD1_CAT --> PD2_PLAN
  PD1_CAT --> TD0_BASE
  PD2_PLAN --> PD2_AI
  L2_AGT --> PD2_AI
  PD2_PLAN --> LX_PED
  LX_PED0 --> LX_PED
  TD0_BASE --> LX_TDX
  LX_CLASS --> LX_TDX
  LX_ERR --> LX_TDX
  PD2_AI --> UI_3
  TD0_BASE --> UI_3
  LX_PED --> UI_3
  LX_TDX --> UI_3
  I1_AUTHZ --> S1_HIER
  O1_ORG --> S1_HIER
  S1_HIER --> S1_ENR
  E1_INV --> S1_ENR
  PD2_PLAN --> S1_LIB
  S1_HIER --> S1_LIB
  S1_HIER --> S1_SSO
  C4_SPACE --> D1_SYL
  S1_HIER --> D1_SYL
  C4_SPACE --> S1_CLS
  S1_HIER --> S1_CLS
  TH1_NOT --> TH1_COMM
  S1_HIER --> TH1_COMM
  D1_SYL --> L4_ICS
  A1_ASG --> S1_ASG
  S1_CLS --> S1_ASG
  S1_ENR --> S1_ASM
  A1_ASG --> S1_ASM
  TH1_COMM --> S1_OFF
  T1_TUT --> S1_OFF
  S1_ASM --> LX_EXAM
  LX_DIAG --> LX_EXAM
  S1_ASM --> S1_MARK
  G1_BOOK --> S1_GRD
  S1_MARK --> S1_GRD
  L2_AGT --> S1_GRD
  S1_GRD --> S1_REP
  S1_REP --> LX_INST
  LX_CLASS --> LX_INST
  S1_REP --> S1_LRS
  L2_AGT --> S1_LRS
  S1_REP --> UI_4
  S1_LRS --> UI_4
  S1_OFF --> UI_4
  S1_LIB --> UI_4
  S1_SSO --> UI_4
  L4_ICS --> UI_4
  TH1_COMM --> UI_4
  LX_INST --> UI_4
  LX_EXAM --> UI_4
  P0_API --> U1_LTI
  S1_SSO --> U1_LTI
  S1_ENR --> U1_PROG
  PD2_PLAN --> U1_PROG
  U1_PROG --> U1_GRAD
  S1_GRD --> U1_GRAD
  U1_GRAD --> C1_CRED
  S1_REP --> U1_QA
  U1_GRAD --> U1_QA
  C1_CRED --> UI_5
  U1_LTI --> UI_5
  U1_QA --> UI_5
  TD0_BASE --> TD1_SIM
  L2_EVAL --> TD1_SIM
  PD2_AI --> TD1_SIM
  TD1_SIM --> UI_6
  X1_FILE --> X1_GATE
  X1_AUD --> X1_GATE
  I1_CONS --> X1_GATE
  M2_RET --> X1_GATE
  E1_SHARE --> X1_GATE
  X1_GATE --> X1_CONF
  UI_5 --> X1_CONF
  UI_6 --> X1_CONF
  classDef crit stroke-width:3px
  class F0_ADR,F0_OPS,F0_RES,F0_GEN,P0_API,I1_TEN,I1_AUTHZ,E1_INV,C4_SPACE,A1_ASG,S1_ASM,S1_MARK,S1_GRD,U1_GRAD,C1_CRED,UI_5,X1_CONF crit
```

## Κρίσιμο μονοπάτι (βάρος 50)

`F0-ADR` → `F0-OPS` → `F0-RES` → `F0-GEN` → `P0-API` → `I1-TEN` → `I1-AUTHZ` → `E1-INV` → `C4-SPACE` → `A1-ASG` → `S1-ASM` → `S1-MARK` → `S1-GRD` → `U1-GRAD` → `C1-CRED` → `UI-5` → `X1-CONF`

## Κύματα παράλληλης εργασίας

Το κύμα δείχνει το νωρίτερο σημείο που μπορεί να ξεκινήσει μια εργασία με βάση μόνο τις εξαρτήσεις της. Εργασίες του ίδιου κύματος δεν εξαρτώνται η μία από την άλλη και τρέχουν παράλληλα. Οι φάσεις κυκλοφορούν με τη σειρά τους: εργασία επόμενης φάσης σε νωρίτερο κύμα σημαίνει ότι μπορεί να προετοιμαστεί νωρίτερα, όχι να κυκλοφορήσει πριν από τη φάση της.

| Κύμα | Εργασίες |
| --- | --- |
| 1 | `F0-ADR` |
| 2 | `F0-OPS` |
| 3 | `F0-RES`, `F1-EVT`, `F2-SET`, `F3-OBS`, `PD1-CAT` |
| 4 | `F0-GEN`, `F1-DSP`, `F2-PLG`, `PD2-PLAN`, `TD0-BASE`, `X1-REC` |
| 5 | `L1-ATT`, `P0-API`, `X1-FILE` |
| 6 | `I1-TEN`, `L2-MOD`, `LX-ERR`, `LX-EVD`, `P0-HOOK`, `P0-WRK` |
| 7 | `I1-AUTHZ`, `L2-AGT`, `LX-DIAG`, `LX-META`, `LX-REM`, `O1-ORG`, `P0-DEP`, `X1-AUD` |
| 8 | `E1-INV`, `I1-CONS`, `L2-EVAL`, `LX-FB`, `LX-MCP`, `LX-PED0`, `LX-PROG`, `LX-SESS`, `LX-WELL`, `M2-RET`, `PD2-AI`, `S1-HIER` |
| 9 | `C4-SPACE`, `E1-SHARE`, `LX-OUT`, `LX-PED`, `LX-UI1`, `S1-ENR`, `S1-LIB`, `S1-SSO`, `TD1-SIM`, `TH1-NOT` |
| 10 | `A1-ASG`, `D1-SYL`, `LX-CLASS`, `LX-QUAL`, `S1-CLS`, `T1-TUT`, `TH1-COMM`, `U1-LTI`, `U1-PROG`, `UI-6`, `X1-GATE` |
| 11 | `A1-BOARD`, `G1-BOOK`, `L4-ICS`, `LX-TDX`, `S1-ASG`, `S1-ASM`, `S1-OFF` |
| 12 | `G1-DASH`, `LX-EXAM`, `S1-MARK`, `UI-3` |
| 13 | `S1-GRD`, `UI-2` |
| 14 | `S1-REP`, `U1-GRAD` |
| 15 | `C1-CRED`, `LX-INST`, `S1-LRS`, `U1-QA` |
| 16 | `UI-4`, `UI-5` |
| 17 | `X1-CONF` |

## Εργασίες ανά φάση

### Φάση 1: Σήματα και μοντέλο μαθητή

| Εργασία | Προαπαιτεί | Κωδικοί | Παραδοτέα | Αποδοχή και πύλη | Μέγεθος, κίνδυνος |
| --- | --- | --- | --- | --- | --- |
| **F0-ADR** ★ ADR 010–028 και οδηγός μοτίβων | — | — | 19 ADR με κατάσταση Accepted (025 τεκμήρια και συνθήκες, 026 οντολογία λαθών, 027 παιδαγωγική στο runtime, 028 μεταγνώση και διαφάνεια προς τον μαθητή); Ενότητα «Ιδρύματα» στο docs/ARCHITECTURE.md | Κάθε απόφαση του εγγράφου αρχιτεκτονικής έχει ADR· οι ανοιχτές Α1–Α4 γράφονται ως Proposed μέχρι να απαντηθούν. Πύλη: tests/adr_index.py: κάθε ADR στο ευρετήριο, μοναδικός αριθμός, κατάσταση έγκυρη | M, L |
| **F0-OPS** ★ Μητρώο λειτουργιών (OperationDescriptor) | F0-ADR | — | Τύπος OperationDescriptor (kind, input/output JSON Schema 2020-12, scope, oversight, idempotent, sideEffects, costClass, timeoutMs, events, deprecation, examples); Μητρώο με register/describe/search; Πρώτες 10 λειτουργίες: ops.*, jobs.*, platform.get_effective_setting | Κάθε descriptor περνά JSON Schema validation και κάθε command δηλώνει ≥1 γεγονός. Πύλη: tests/ops_registry.js: έγκυροι descriptors, μοναδικά ονόματα, command ⇒ events.length ≥ 1, query ⇒ events κενό | L, M |
| **F0-RES** ★ Περίβλημα αποτελέσματος και κατάλογος σφαλμάτων | F0-OPS | — | OperationResult (data, receipt, reasons, nextActions, warnings, provenance); NoemaError code ↔ failureClass/retryClass/HTTP (RFC 9457) | Κάθε κωδικός NoemaError έχει failureClass, retryClass, HTTP status και ενέργεια πελάτη. Πύλη: tests/error_catalog.js: πλήρης χαρτογράφηση, Problem Details round-trip | M, L |
| **F1-EVT** Γεγονότα: φάκελος CloudEvents και schemas | F0-OPS | — | Φάκελος CloudEvents 1.0 (tenantid, correlationid, traceparent); Schema ανά γεγονός (209 του καταλόγου ως stubs); Το υπάρχον outbox της συσκευής γράφει τον νέο φάκελο; Συγχώνευση συχνών αλλαγών ανά παράθυρο | Κάθε γεγονός της συσκευής περνά το schema του και γράφεται στην ίδια συναλλαγή με την αλλαγή. Πύλη: tests/event_envelope.js: schemas, φάκελος, διακοπή μετά το commit στο IndexedDB | L, H |
| **F2-SET** Μητρώο ρυθμίσεων, flags, rollout modes | F0-OPS | — | Schema ρύθμισης (τύπος, προεπιλογή, επίπεδα, κλείδωμα, εύρος); Resolver platform›tenant›unit›programme›section›group›person με προέλευση; Rollout modes disabled/observe_only/soft_block/hard_block | Η ενεργή τιμή και η προέλευσή της βγαίνουν σωστά για κάθε συνδυασμό επιπέδων και κλειδωμάτων. Πύλη: tests/settings_resolver.js: πίνακας 40 περιπτώσεων, κλείδωμα από ανώτερο επίπεδο, εύρος | M, M |
| **F0-GEN** ★ Γεννήτριες OpenAPI 3.2, MCP, SDK TS, docs | F0-OPS, F0-RES | — | tools/gen/openapi.mjs → dist/openapi.json; tools/gen/mcp.mjs → tool definitions με inputSchema/outputSchema/annotations; tools/gen/sdk-ts.mjs; tools/gen/docs.mjs → docs/api/*.md | Τα παραγόμενα αρχεία είναι ντετερμινιστικά (ίδια είσοδος ⇒ ίδια bytes) και περνούν τους validators. Πύλη: tests/gen_golden.js: golden files για 10 λειτουργίες· openapi lint· MCP tools/list ταξινομημένο | L, M |
| **F2-PLG** Plugin kinds και sandbox | F2-SET, F0-OPS | — | Kinds: κλίμακα, ανιχνευτής σήματος, πράκτορας, παραλλαγή, εξαγωγή, πάροχος; Manifest με δικαιώματα; Sandbox (Worker/iframe) για τρίτους | Plugin χωρίς δικαίωμα δεν φτάνει σε δεδομένα άλλου context. Πύλη: tests/plugin_sandbox.js | M, H |
| **X1-REC** Εγγραφές αποφάσεων πρακτόρων στη συσκευή (AI Act) | F1-EVT | — | DecisionRecord για κάθε απόφαση πράκτορα (λόγοι, εκδόσεις, είσοδοι); Εξήγηση στον μαθητή | Κάθε απόφαση πράκτορα έχει εγγραφή που την εξηγεί και την αναπαράγει. Πύλη: tests/decision_records.js | M, M |
| **L1-ATT** Attempt v2 και ημερολόγιο σημάτων | F0-OPS, F1-EVT, F2-PLG | — | Attempt v2 ως επέκταση του answer.given του noema.events/v1 (choice, ms, hints, changes, mode, probe) και νέοι τύποι μόνο για πράξεις του μαθητή (Δ §13.2), με EVENT_INFO, xAPI και μεταναστεύσεις; Ανιχνευτές σημάτων ως plugins (διατήρηση, χρόνος, είδος λάθους, κενά, μεταγνώση, κόπωση, βαρεμάρα); Σήματα ως εκδοσιμένα παράγωγα αρχεία· τα γεγονότα μένουν η πηγή | Τα σήματα ξαναχτίζονται ίδια από τα γεγονότα (ντετερμινιστικά). Πύλη: src/features/study/domain/learner/learner.test.ts (signals_replay: τρεις συνθετικοί μαθητές με γνωστή αλήθεια) + src/composition/learner-ops.test.ts (attempt v2 μέσω του bus) + tests/events_schema | L, M |
| **X1-FILE** Τεχνικός φάκελος και DPIA ανά λειτουργία | X1-REC | — | Πρότυπο φακέλου (άρθρα 9–17, 27, 72–73); DPIA template; Ενημέρωση σε κάθε πακέτο | Κάθε πακέτο με λειτουργία υψηλού κινδύνου έχει ενότητα στον φάκελο πριν κλείσει. Πύλη: tests/compliance_file.py: κάθε code υψηλού κινδύνου έχει ενότητα | M, L |
| **L2-MOD** Μοντέλο μαθητή L0–L4 | L1-ATT, F2-SET | — | Στρώματα L0 γεγονότα → L1 σήματα → L2 κατάσταση → L3 ερμηνεία → L4 σχέδιο, χωρίς εξαρτήσεις προς τα πάνω; Snapshots και rebuild | Κανένα στρώμα δεν εισάγει ανώτερο (dependency-cruiser). Πύλη: src/features/study/domain/learner/learner.test.ts: κανένα στρώμα δεν εισάγει ανώτερο (έλεγχος imports), rebuild = ίδιο αποτέλεσμα, snapshotIsCurrent ανά εκδόσεις | L, M |
| **LX-ERR** Οντολογία λαθών, ετικέτες περιεχομένου, βιβλιοθήκη παρανοήσεων | L1-ATT | Ξ2, Ξ3, Ξ4 | ErrorTaxonomy (10 οικογένειες, ~70 υποτύποι + item_defect, interface_barrier, 5 γλώσσες); Crosswalk: οι 13 cats του χάρτη κεφαλαίου → υποτύποι → D01–D21 → διάσταση → τρόπος αποκατάστασης; Κανόνας pipeline: tags δίπλα στο why κάθε επιλογής· κάθε trap.misconception γίνεται εγγραφή της βιβλιοθήκης; Misconception (16 πεδία) στο πακέτο; Έλεγχος «δύο υποθέσεις χωρίς διακριτική άσκηση» | Κάθε υποτύπος έχει οικογένεια, πλαίσιο, priors που αθροίζουν 1 και κάρτα· τα παλιά πακέτα διαβάζονται χωρίς σφάλμα. Πύλη: src/contracts/errors/errors.test.ts (ταξινομία και crosswalk) + src/features/content/domain/error_tags.test.ts (distractor.tags, αντίπαλες παρανοήσεις χωρίς διακριτική άσκηση) | L, M |
| **LX-EVD** Τεκμήρια με συνθήκη παρατήρησης | L1-ATT | Ξ1 | Evidence ως προβολή του υπάρχοντος fold (domain/projections): συνθήκη, οικογένεια, revealed, εγκυρότητα, w ανά learnable (lr); Boss και lightning ως ανεξάρτητα τεκμήρια, νύξεις δραστηριοτήτων ως υποστηριζόμενα; ⚑ ακυρώνει τεκμήριο και ξαναϋπολογίζει | Κατάκτηση μόνο από ανεξάρτητα τεκμήρια· τρεις ενέργειες σε ένα περιστατικό μετρούν ως ένα. Πύλη: src/features/study/domain/learner/learner.test.ts: νύξη ⇒ υποστηριζόμενο, τρεις ενέργειες σε ένα περιστατικό μετρούν ως ένα, ⚑ ακυρώνει τεκμήριο | M, M |
| **L2-AGT** Πράκτορες μαθητή: blackboard, κυβερνήτης, κατάλογος ενεργειών | L2-MOD, X1-REC | — | 10 πράκτορες ως plugins με ελάχιστη δύναμη; Proposal → κυβερνήτης (κανόνες, όρια, rollout mode) → Decision → OutcomeMeasured; Σχεδιαστής συνεδρίας (session blueprint); Το LLM γράφει μόνο κείμενο | Κάθε απόφαση έχει εγγραφή με λόγους και μπορεί να αναιρεθεί από τον άνθρωπο. Πύλη: src/features/agents/domain/agents.test.ts: πρόταση εκτός ορίων (δύναμη, manifest, πολιτική) απορρίπτεται, observe_only καταγράφει χωρίς να εφαρμόζει, override καταγράφεται χωρίς να ξαναγράφεται η απόφαση, ίδια γεγονότα ⇒ ίδιες αποφάσεις byte προς byte + src/composition/agents-ops.test.ts (agents.* μέσω του bus) | XL, H |
| **LX-DIAG** Ιχνηλάτης υποθέσεων, διακριτικές δοκιμές, εντοπισμός κενού, κλείσιμο | LX-EVD, LX-ERR, L2-MOD | Ξ5, Ξ6, Ξ7, Ξ9 | Hypothesis με καταστάσεις και επίπεδα στήριξης; ProbeSelector (IG − κόστος) με κανόνες διακοπής; Δυαδική αναζήτηση προαπαιτουμένου; Επανέλεγχος 1/7/21/35 και υποτροπή; Συμφιλίωση κενού και παρανόησης | Τα fixtures κενού, παρανόησης, ολισθήματος, παρεμβολής δίνουν τη σωστή κατάσταση και παρέμβαση· καμία δοκιμή όταν η παρέμβαση είναι κοινή. Πύλη: src/features/study/domain/learner/diagnosis.test.ts: παρανόηση, κενό, ολίσθημα, παρεμβολή, καμία δοκιμή όταν η παρέμβαση είναι κοινή, κλείσιμο και υποτροπή, αναζήτηση προαπαιτουμένου μέσω needs, ίδια γεγονότα ⇒ ίδιες υποθέσεις + src/composition/agents-ops.test.ts | XL, H |
| **LX-META** Πρόγραμμα μεταγνώσης, βαθμονόμηση, τρόποι μελέτης, χρονολόγιο | L2-MOD, LX-EVD | Ξ14, Ξ15, Ξ16, Ξ17 | Στάδια 0–5 με πύλες και σβήσιμο προτροπών; Πακέτο «Μαθαίνω πώς μαθαίνω» (12 μικρομαθήματα, 5 γλώσσες, Q0); Brier, ECE, bias, resolution, JOL, καταλληλότητα βοήθειας; Βαθμονόμηση από τα υπάρχοντα κουμπιά βεβαιότητας (answer.given.conf); Επιλογή τρόπου μελέτης από τους υπάρχοντες τρόπους εξάσκησης και απόδοσή του (όχι loadouts); Μεταγνωστικό χρονολόγιο, προκλήσεις | Οι μετρήσεις βγαίνουν σωστές σε fixture· οι πύλες ανοίγουν και κλείνουν με τα κριτήρια. Πύλη: src/features/study/domain/learner/diagnosis.test.ts: βαθμονόμηση (Brier, ECE, bias, resolution), στάδια και πύλες, τρόποι μελέτης, JOL, χρονολόγιο + src/composition/agents-ops.test.ts + tests/learn_how_to_learn.js (το πακέτο «Μαθαίνω πώς μαθαίνω»: 12 μικρομαθήματα, κεφάλαιο k = μάθημα k, Q0 στα αγγλικά, μεταφράσεις el, ru, de, fr) | L, M |
| **LX-REM** Βιβλιοθήκη αποκατάστασης και τεχνικές αντιπαραβολής | LX-ERR | Ξ8, Ξ33 | 20 τρόποι αποκατάστασης από υλικό του πακέτου (πίνακες compare, ασκήσεις distinguish και predict, ζεύγη with, σημεία edge, debug playbooks, reveal, mnemonic), LLM μόνο όταν δεν υπάρχει υλικό; Προρυθμίσεις: ελάχιστα ζεύγη, ανασύνθεση, παραγωγική αποτυχία, εμβόλιο, POE, προεξέταση, χρονικές προκλήσεις | Κάθε υποτύπος έχει ≥1 κάρτα· καμία κάρτα δεν δίνει τη λύση της άσκησης που απέτυχε. Πύλη: src/features/study/domain/learner/diagnosis.test.ts: κάθε υποτύπος έχει κάρτα με υλικό του πακέτου, η άσκηση που απέτυχε δεν χρησιμοποιείται ποτέ, τεχνικές αντιπαραβολής (ελάχιστα ζεύγη, ανακάτεμα, POE, refutation) | L, M |
| **L2-EVAL** Αξιολόγηση πρακτόρων και βρόχος αποτελέσματος | L2-AGT | — | Μετρική επιτυχίας ανά πράκτορα; Shadow σύγκριση πριν από soft_block | Ένας πράκτορας περνά σε soft_block μόνο με μετρημένη βελτίωση στο fixture. Πύλη: src/features/agents/domain/agents.test.ts: μέτρα μετά την απόφαση, σύγκριση με τη σκιά (observe_only), προώθηση μόνο με μετρημένο όφελος σε αρκετές περιπτώσεις | M, M |
| **LX-FB** Συνθέτης ανατροφοδότησης και αυτοεξήγηση | LX-EVD, LX-REM | Ξ12, Ξ13 | 13 μορφές με πίνακα επιλογής; Νύξεις H0–H5 ως συνθήκη τεκμηρίου; 4 επίπεδα αποκάλυψης, feedforward; 14 μορφές αυτοεξήγησης χωρίς πληκτρολόγηση | Λάθος με υψηλή βεβαιότητα δίνει αναλυτική εξήγηση· επιτυχία μετά από H4 ακολουθείται από ανεξάρτητη άσκηση. Πύλη: src/features/study/domain/learner/diagnosis.test.ts: λάθος με υψηλή βεβαιότητα ⇒ αναλυτική εξήγηση, επιτυχία μετά από H4 ⇒ ανεξάρτητη άσκηση, νύξεις μετά από χρόνο σκέψης, αυτοεξήγηση D06/D07 + src/composition/agents-ops.test.ts | L, M |
| **LX-MCP** Εργαλεία MCP μάθησης και Claude ως καθρέφτης | LX-DIAG, LX-META, X1-REC | Ξ32 | get_learner_model, get_failure_trace, explain_hypothesis, get_metacog_profile, explain_decision; Ασκήσεις του tutor ως tutor.exercise_graded στο ημερολόγιο; Ρόλοι καθρέφτη χωρίς λύσεις | Τα εργαλεία δίνουν μόνο ό,τι επιτρέπει το grant· η έξοδος του LLM περνά schema. Πύλη: src/connector/tools/learning.test.ts (noema_learning: σελίδες, όψεις, χωρίς λύσεις ή πιθανότητες· βαθμοί του tutor ως tutor.exercise_graded) | M, M |
| **LX-PED0** Παιδαγωγική πολιτική αυτομελέτης (πρότυπο «Αυτομελέτη noema») | L2-AGT, F2-SET | — | Προεπιλεγμένα bindings για ανάκληση, διάστημα, ανακάτεμα, υπερδιόρθωση, μεταγνώση, σκαλωσιά; Απαντήσεις ερωτηματολογίου tutor ως όροι | Η συνεδρία αυτομελέτης ακολουθεί τα bindings και εξηγεί ποιος όρος οδήγησε σε κάθε κίνηση. Πύλη: src/features/agents/domain/agents.test.ts: κάθε ενέργεια δικαιολογείται από binding της πολιτικής noema-self-study@1.0.0, οι απαντήσεις του tutor ως όροι, κάθε βήμα της συνεδρίας λέει ποιος όρος το οδήγησε | M, M |
| **LX-PROG** Πρόοδος μαθητή, κριτήρια κατάκτησης, διαφάνεια | LX-DIAG, LX-META | Ξ20, Ξ31 | Καρτέλες στην υπάρχουσα Πρόοδο: προφίλ δεξιοτήτων, χρονολόγιο, τα λάθη μου, διατήρηση από FSRS, εβδομαδιαία σύνοψη; Κατάσταση ανά learnable στις «Πληροφορίες» του κεφαλαίου και ανά βήμα στον χάρτη του Roadmap; Κριτήρια κατάκτησης → πρόταση τεστ επιπέδου; Ορατότητα: ο μαθητής πρώτος | «Χρειάζεται δοκιμή» όπου λείπει κάλυψη· καμία υπόθεση δεν φεύγει χωρίς share contract. Πύλη: src/composition/agents-ops.test.ts (learn.get_progress) + src/composition/learner-loop.test.ts + src/ui/test/learning.test.ts (καρτέλες Προόδου) | M, L |
| **LX-SESS** Συνθέτης συνεδρίας, γιατί αυτό, κατάσταση ανά πλαίσιο | L2-AGT, LX-DIAG | Ξ10, Ξ11, Ξ34 | SessionBlueprint με φάσεις και δύο λωρίδες, πάνω στους υπάρχοντες γύρους (statechart, «↻ άλλη γωνία» από την υπόθεση), ανοίγει από το «Συνέχεια» του Today; Κινήσεις με έναυσμα και δύναμη; «Γιατί αυτό» και 2–3 εναλλακτικές; FSRS ή HLR ανά τύπο κάρτας, κατάσταση ανά πλαίσιο; Placement και επιστροφή μετά από απουσία | Ίδια γεγονότα και έκδοση πολιτικής δίνουν ίδια συνεδρία· κάθε πρόταση έχει λόγο. Πύλη: src/features/agents/domain/agents.test.ts (σχέδιο συνεδρίας, επιστροφή μετά από απουσία, τέλος συνεδρίας) + src/composition/agents-ops.test.ts (get_next_activity, choose_alternative, explain_decision) + src/composition/learner-loop.test.ts (στη συσκευή) | L, M |
| **LX-WELL** Κατάσταση κόπωσης και βαρεμάρας, προϋπολογισμός παρεμβάσεων, κίνητρο | L2-AGT | Ξ18, Ξ19 | CognitiveState μόνο από συμπεριφορά; InterventionBudget, ήσυχη λειτουργία; Πάγωμα σερί, δείκτης διατήρησης, ορόσημα | Η 4η παρέμβαση σε συνεδρία αναβάλλεται· κανένα κείμενο ενοχής. Πύλη: src/features/agents/domain/agents.test.ts: η 4η παρέμβαση αναβάλλεται, ήσυχη λειτουργία και ώρες ησυχίας αναβάλλουν + src/composition/agents-texts.test.ts: κανένα κείμενο ενοχής, βιασύνης ή φόβου απώλειας + src/composition/agents-ops.test.ts: πάγωμα σερί | M, M |
| **LX-OUT** Αξιολόγηση παρεμβάσεων και ανατροφοδότησης | L2-EVAL, LX-FB | Ξ28 | Προδηλωμένο μέτρο ανά παρέμβαση; Αποτελεσματικότητα ανατροφοδότησης (5 ερωτήματα); Μέτρα-φύλακες | Πολιτική που βελτιώνει την έκβαση αλλά αυξάνει την εγκατάλειψη δεν προωθείται. Πύλη: src/features/agents/domain/agents.test.ts: πολιτική που βελτιώνει την έκβαση αλλά αυξάνει την εγκατάλειψη δεν προωθείται, 5 ερωτήματα αποτελεσματικότητας ανατροφοδότησης, σύγκριση παρεμβάσεων με διάστημα 95 % | M, M |
| **LX-UI1** Οθόνες φάσης 1: συνεδρία, ανατροφοδότηση, πρόοδος, μεταγνώση, ήσυχο πάνελ | LX-SESS, LX-FB, LX-PROG, LX-META, LX-WELL | Μ4 | Μέσα στις υπάρχουσες οθόνες, χωρίς νέες: Today (συνεδρία, «γιατί αυτό»), γύρος (νύξεις, επίπεδα αποκάλυψης, «τι έγινε;»), γυμναστήριο λαθών ανά μοτίβο, καρτέλες Προόδου, στάδια μεταγνώσης, ήσυχο πάνελ πρακτόρων | axe + 320px + i18n (en, el, ru, de, fr). Πύλη: src/ui/test/learning.test.ts (Today: επόμενο βήμα, «γιατί αυτό», εναλλακτικές, πρόβλεψη· Πρόοδος: καρτέλες, στάδια) + src/composition/learner-loop.test.ts + src/features/study/ui/test/helps.test.ts (γύρος: νύξεις ένα επίπεδο τη φορά, «τι έγινε;»· γυμναστήριο λαθών ανά μοτίβο) + src/composition/learner-door.test.ts + src/composition/shell/learner-ui.test.ts (το μικρομάθημα ανοίγει το κεφάλαιό του) | XL, M |

### Φάση 2: Ιδιαίτερος και μικρή τάξη

| Εργασία | Προαπαιτεί | Κωδικοί | Παραδοτέα | Αποδοχή και πύλη | Μέγεθος, κίνδυνος |
| --- | --- | --- | --- | --- | --- |
| **F3-OBS** Παρατηρησιμότητα: OpenTelemetry και SLO | F0-OPS | — | Traces/metrics/logs με traceparent σε HTTP και _meta σε MCP; Πίνακες Grafana, SLO ανά λειτουργία; Καμία προσωπική πληροφορία σε attributes | Ένα αίτημα φαίνεται από τον browser μέχρι το worker με ένα trace. Πύλη: src/composition/api.test.ts (telemetry_pii): απαγορευμένα πεδία δεν φτάνουν στον exporter· src/adapters/otel/otel.test.ts | M, L |
| **F1-DSP** Server outbox, inbox, dispatcher με pgmq | F1-EVT | — | Πίνακες outbox/inbox ανά context στον server; Μητρώο συνδρομητών (context, projection, webhook); Ουρά μόνο με συνδρομητή, αλλιώς μένει στο outbox; Καθαρισμός outbox με τη διατήρηση; AsyncAPI 3.0 από τα schemas | Γεγονός χωρίς συνδρομητή δεν μπαίνει σε ουρά· με συνδρομητή φτάνει μία φορά λογικά. Πύλη: src/composition/noema-worker.test.ts (dispatch): 0 μηνύματα χωρίς συνδρομητή, 1 με έναν, retry με backoff, dead-letter | M, M |
| **P0-API** ★ noema-api: composition root HTTP + MCP | F0-GEN, F1-DSP, F3-OBS | — | HTTP router από το μητρώο (ETag/If-Match, Idempotency-Key, 202 jobs, cursor, RateLimit, Deprecation/Sunset); MCP 2026-07-28 stateless με structuredContent; Health/readiness | Η ίδια λειτουργία δίνει ίδιο αποτέλεσμα από HTTP και MCP. Πύλη: src/composition/api.test.ts (api_parity): ≥ 10 λειτουργίες, HTTP ≡ MCP | L, H |
| **I1-TEN** ★ Tenants, memberships και RLS | P0-API | Α1, Α5 | Tenant με προεπιλογές ανά τύπο (Abstract Factory); Person, Membership, εναλλαγή; tenant_id + RLS σε κάθε πίνακα | Κανένα query δεν βλέπει γραμμή άλλου tenant. Πύλη: tests/rls_isolation.py: κάθε πίνακας, κάθε ρόλος, διασταυρωμένα tenants | L, H |
| **P0-HOOK** Webhooks (Standard Webhooks) | F1-DSP, P0-API | — | Συνδρομή, υπογραφή, retry, replay | Υπογραφή επαληθεύεται· replay ξαναστέλνει ίδιο id. Πύλη: tests/webhooks.js | M, M |
| **P0-WRK** noema-worker: jobs, dispatcher, πράκτορες ιδρύματος | P0-API | — | Εκτέλεση jobs με checkpoints και ακύρωση; pg_cron για προγραμματισμένα; Graceful shutdown | Job που κόβεται στη μέση συνεχίζει από το checkpoint. Πύλη: src/composition/noema-worker.test.ts (jobs_resume) | M, M |
| **I1-AUTHZ** ★ authorize(): RBAC + ReBAC + ABAC και παραγόμενη RLS | I1-TEN | Α3 | Ενσωματωμένοι ρόλοι; Σχέσεις (teacher_of, guardian_of, co_teacher); explain_access | Κάθε λειτουργία ελέγχεται από authorize() και η RLS παράγεται από τους ίδιους κανόνες. Πύλη: tests/authz_matrix.js: ρόλος × λειτουργία × σχέση | L, H |
| **O1-ORG** Οργάνωση ενός επιπέδου | I1-TEN | — | Μονάδα ενός επιπέδου για ιδιαίτερο/φροντιστήριο | Ιδιαίτερος με 5 μαθητές στήνεται σε <5 λεπτά. Πύλη: tests/org_small.js | S, L |
| **P0-DEP** Helm charts και CI deploy στο cluster | P0-API, P0-WRK | — | Charts noema-api/noema-worker; Secrets, HPA, PDB, NetworkPolicy; Backups WAL-G/pgBackRest + PITR | Deploy σε staging namespace και rollback με ένα βήμα. Πύλη: Staging smoke test στο CI | M, M |
| **X1-AUD** Αρχείο ενεργειών με αλυσίδα hash και ουρές εποπτείας | F1-DSP, I1-TEN | Μ1 | AuditEntry με αλυσίδα hash; Ουρές εποπτείας review/approve στον server | Αλλοίωση μιας εγγραφής εντοπίζεται από τον έλεγχο αλυσίδας. Πύλη: tests/audit_chain.js | M, M |
| **E1-INV** ★ Προσκλήσεις και εγγραφή σε τμήμα | I1-AUTHZ, O1-ORG, F1-DSP | Β1 | Σύνδεσμος, κωδικός, QR; Αποδοχή ⇒ Membership + Enrolment | Η ίδια πρόσκληση δεν δημιουργεί διπλή εγγραφή. Πύλη: tests/invite_accept.js | M, M |
| **I1-CONS** Συναίνεση γονέα και DPA | I1-TEN, X1-AUD | Β5, Μ3 | Consent ανά σκοπό και έκδοση κειμένου; Υπογραφή DPA ανά ίδρυμα | Απόσυρση συναίνεσης σταματά την επεξεργασία στο επόμενο γεγονός. Πύλη: tests/consent_withdraw.js | M, H |
| **M2-RET** Διατήρηση, εξαγωγή και διαγραφή δεδομένων | I1-TEN, X1-AUD | Μ2 | RetentionPolicy ανά κατηγορία; Saga διαγραφής σε όλα τα contexts; Εξαγωγή δεδομένων | Η διαγραφή φτάνει σε κάθε context και αφήνει μόνο ανωνυμοποιημένα συγκεντρωτικά. Πύλη: tests/erasure_saga.js | L, H |
| **C4-SPACE** ★ Χώρος τάξης | E1-INV | Γ1 | ClassSpace (ροή, υλικό, φάκελος vault, Roadmaps) | Μαθητής βλέπει μόνο τις τάξεις του. Πύλη: tests/classspace.js | M, L |
| **E1-SHARE** Κοινή προβολή ανά εγγραφή (share contract) | E1-INV, L1-ATT | Β10 | 5 βήματα του share contract; Φίλτρο στη συσκευή πριν το outbox; Portability: ο μαθητής κρατά το ιστορικό του | Κανένα γεγονός εκτός contract δεν φτάνει στον server. Πύλη: tests/share_contract.js: 20 γεγονότα, μόνο τα επιτρεπτά φεύγουν | L, H |
| **TH1-NOT** Ειδοποιήσεις (υποδομή) | E1-INV, F1-DSP | Θ3 | NotificationPreference, Delivery, Web Push/SMTP; Ήσυχες ώρες | Ήσυχες ώρες τηρούνται ανά ζώνη ώρας. Πύλη: tests/notifications_quiet.js | M, M |
| **A1-ASG** ★ Εργασίες, υποβολές, ρουμπρίκες, ομαδικές | E1-INV, C4-SPACE | Ε1, Ε2, Ε3, Ε4, Ε5, Ε6 | Ανάθεση από πακέτο/τράπεζα/AI (review); Παραλήπτες, παραλλαγές, προθεσμίες, παρατάσεις; Υποβολή αρχείου/φωτογραφίας/ήχου; Ρουμπρίκα, σχόλια, επανυποβολή; GroupSubmission, PeerReview | Υποβολή offline συγχρονίζεται μία φορά και κρατά τη σωστή ώρα. Πύλη: tests/submission_offline.js | XL, M |
| **LX-CLASS** Εικόνα τάξης, παρατηρήσεις, αντίθετο τεκμήριο, διαφωνία | C4-SPACE, E1-SHARE, LX-DIAG, P0-API | Ξ22, Ξ23 | ClassInsight (4 ερωτήσεις), χάρτης παρανοήσεων, ομάδες, μάθημα ανατροφοδότησης; Παρατήρηση 2 πατημάτων, αντίθετο τεκμήριο, επανεκτίμηση, διαφωνία | Κελί με λιγότερους από 5 μαθητές δεν φαίνεται· αντίθετο τεκμήριο αλλάζει την υπόθεση με DecisionRecord. Πύλη: tests/class_insight.js + tests/counter_evidence.js | L, M |
| **LX-QUAL** Ποιότητα περιεχομένου από τα λάθη | E1-SHARE, LX-ERR, P0-WRK | Ξ27 | DistractorStats, αρνητική διάκριση, διαρροή, ύποπτα αποσπάσματα | Απόσπασμα που διαλέγουν οι καλύτεροι σημαίνεται και τα τεκμήρια επανυπολογίζονται. Πύλη: tests/distractor_stats.js | M, L |
| **T1-TUT** Ιδιαίτερος: πελάτες, κρατήσεις, χρεώσεις, αναφορά γονέα | E1-INV, TH1-NOT | Ι1, Ι2, Ι3, Ι4 | Client, ClientNote; Availability, Booking, CancellationPolicy; LessonPackage, Charge (καταγραφή); Αναφορά γονέα | Διπλή κράτηση της ίδιας ώρας απορρίπτεται. Πύλη: tests/booking_conflict.js | L, M |
| **X1-GATE** Πύλη συμμόρφωσης πριν από το πρώτο ίδρυμα | X1-FILE, X1-AUD, I1-CONS, M2-RET, E1-SHARE | — | Χαρτογράφηση κινδύνου των λειτουργιών της φάσης 2; DPIA, DPA, αρχείο δραστηριοτήτων, οδηγίες χρήσης; Ανθρώπινη εποπτεία και καταγραφή ενεργές | Κανένα ίδρυμα δεν ενεργοποιείται πριν κλείσει η πύλη· οι επόμενες φάσεις ενημερώνουν τον φάκελο για ό,τι προσθέτουν. Πύλη: tests/compliance_file.py: κάθε λειτουργία της φάσης 2 έχει ενότητα και DPIA | M, H |
| **A1-BOARD** Πίνακας εκκρεμοτήτων | A1-ASG | Ε7 | PendingWorkBoard ανά ρόλο | Ο πίνακας ενημερώνεται σε <5 s από την υποβολή. Πύλη: tests/pending_board.js | S, L |
| **G1-BOOK** Βαθμολόγιο, κλίμακες, πρόοδος στόχων | A1-ASG | Ζ1, Ζ2, Ζ3 | Κατηγορίες, βάρη, GradeEntry; Κλίμακες ως plugins (20βαθμη, 10βαθμη, A–F, ECTS); OutcomeProgress | Ο τελικός βαθμός ξαναϋπολογίζεται ίδιος από τα entries. Πύλη: tests/gradebook_calc.js | L, M |
| **G1-DASH** Πίνακες ελέγχου ανά ρόλο | G1-BOOK, A1-BOARD | Ζ4 | Μαθητής, καθηγητής, γονέας, διεύθυνση | Κάθε αριθμός έχει «από πού βγαίνει». Πύλη: tests/dashboards.js | M, L |
| **UI-2** Οθόνες φάσης 2 (ιδιαίτερος, τάξη, εργασίες, βαθμολόγιο) | T1-TUT, A1-BOARD, G1-DASH, TH1-NOT, E1-SHARE, X1-GATE, LX-CLASS, LX-QUAL | Μ4 | Οθόνες με τους κανόνες UI του έργου (λιτές, 320px χωρίς οριζόντια κύλιση); Κείμενα σε en, el, ru, de, fr; WCAG 2.2 AA | Κάθε οθόνη περνά axe και τον έλεγχο 320px. Πύλη: tests/a11y.js + tests/i18n.js + e2e φάσης 2 | XL, M |

### Φάση 3: Επιμόρφωση, βάση

| Εργασία | Προαπαιτεί | Κωδικοί | Παραδοτέα | Αποδοχή και πύλη | Μέγεθος, κίνδυνος |
| --- | --- | --- | --- | --- | --- |
| **PD1-CAT** Κατάλογος παιδαγωγικής (εισαγωγή από lil_greekling) | F0-OPS | Τ1 | Άξονες, όροι, πρότυπα, itemDimensions, bindings; ACL από τη μορφή του lil_greekling; Εκδόσεις καταλόγου | Εισαγωγή του ίδιου release είναι ταυτοδύναμη. Πύλη: tests/pedagogy_import.js | L, M |
| **PD2-PLAN** Σχέδιο μαθήματος με παιδαγωγική και έλεγχοι διαστάσεων | PD1-CAT | Δ2, Δ3, Τ3 | LearningOutcome, ταξινομίες στόχων (objective-taxonomy); LessonPlan (φάσεις, χρόνος, στόχοι, παιδαγωγική ανά άξονα); Πρότυπα, πρότυπο «Αυτομελέτη noema», DimensionCheck | Ένα σχέδιο με όρο που απαιτεί διάσταση χωρίς κάλυψη δείχνει σαφές μήνυμα. Πύλη: tests/dimension_check.js | L, M |
| **TD0-BASE** Επιμόρφωση: πρόβα, σύντομες προσομοιώσεις, πρόοδος | PD1-CAT | Δ8, Τ2 | Rehearsal; Σύντομα σενάρια | Ένα σενάριο ξαναπαίζεται ντετερμινιστικά με seed. Πύλη: tests/simulation_seed.js | L, M |
| **PD2-AI** Πρόχειρο με AI (review) | PD2-PLAN, L2-AGT | Δ4 | DraftRequest → πρόχειρο που ελέγχει ο καθηγητής | Τίποτα από AI δεν φτάνει στον μαθητή χωρίς έγκριση. Πύλη: tests/draft_review.js | M, M |
| **LX-PED** Παιδαγωγική στο runtime με εκπαιδευτικό και προβλέψεις εκπαιδευτικού | PD2-PLAN, LX-PED0 | Ξ21, Ξ24 | PedagogyBinding και κάλυψη ανά όρο; PedagogyPolicy με 7 επίπεδα προτεραιότητας; Μύθοι απορρίπτονται; Προβλέψεις εκπαιδευτικού | Ο αυτόματος επιλογέας δεν αλλάζει σιωπηρά επιλογή εκπαιδευτικού· κάθε απόρριψη έχει κωδικό λόγου. Πύλη: tests/pedagogy_policy.js + tests/teacher_prediction.js | L, M |
| **LX-TDX** Από την τάξη στην επιμόρφωση και διαγνωστική ικανότητα | TD0-BASE, LX-CLASS, LX-ERR | Ξ25, Ξ26 | Ιδιωτικές προτάσεις επιμόρφωσης από μοτίβα; 4 κριτήρια διαγνωστικής ικανότητας, ανασύνθεση λάθους, assessment of assessment; Εικονικοί μαθητές με κρυφή παρανόηση από τη βιβλιοθήκη | Δύο διαφορετικές καλές δοκιμές παίρνουν πλήρη πίστωση· καμία πρόταση δεν φτάνει σε τρίτο. Πύλη: tests/diagnostic_competence.js + tests/training_suggestions.js | L, M |
| **UI-3** Οθόνες φάσης 3 | PD2-AI, TD0-BASE, LX-PED, LX-TDX | Μ4 | Σχεδιασμός μαθήματος, κατάλογος, επιμόρφωση | axe + 320px + i18n. Πύλη: tests/a11y.js + e2e φάσης 3 | L, M |

### Φάση 4: Σχολείο

| Εργασία | Προαπαιτεί | Κωδικοί | Παραδοτέα | Αποδοχή και πύλη | Μέγεθος, κίνδυνος |
| --- | --- | --- | --- | --- | --- |
| **S1-HIER** Ιεραρχία, ρόλοι ανά μονάδα, ημερολόγιο, branding, πόροι | I1-AUTHZ, O1-ORG | Α2, Α4, Α6, Α7, Α8, Γ3 | OrgUnit δέντρο; Ρόλοι ανά μονάδα; Ημερολόγιο, εξάμηνα, αργίες; Branding, domain; Αίθουσες, κρατήσεις | Ρόλος σε μονάδα κληρονομείται στις υπομονάδες και όχι προς τα πάνω. Πύλη: tests/org_tree.js | L, M |
| **S1-ENR** Αιτήσεις, κύκλος ζωής εγγραφής, φάκελος μαθητή | S1-HIER, E1-INV | Β6, Β8, Β9 | Application, Waitlist; Enrolment state machine; StudentRecord, Guardian, Accommodation (κρυπτογραφημένο) | Μη έγκυρη μετάβαση απορρίπτεται με λόγο. Πύλη: tests/enrolment_states.js | L, H |
| **S1-LIB** Βιβλιοθήκη ιδρύματος και πρότυπα μαθημάτων | PD2-PLAN, S1-HIER | Δ5, Δ7 | Library, ContentVersion, ApprovalRequest; CourseTemplate, αντιγραφή σε νέο εξάμηνο | Αντιγραφή μαθήματος δεν μεταφέρει δεδομένα μαθητών. Πύλη: tests/course_copy.js | M, M |
| **S1-SSO** SSO, παιδικοί κωδικοί, εισαγωγή μαθητών | S1-HIER | Β2, Β3, Β4, Λ2 | SAML/OIDC, SCIM; Κωδικός εικόνας, κάρτα QR; CSV preview → apply, OneRoster 1.2, Google/MS | Η εισαγωγή είναι ταυτοδύναμη με ExternalIdMap. Πύλη: tests/roster_import.js | L, H |
| **D1-SYL** Ύλη με ημερομηνίες, προγραμματισμένη δημοσίευση, ωρολόγιο | C4-SPACE, S1-HIER | Δ1, Δ6, Γ4 | Roadmap με ημερομηνίες; PublicationSchedule; Timetable, Meeting | Περιεχόμενο εμφανίζεται ακριβώς στην ώρα του tenant. Πύλη: tests/release_schedule.js (ζώνες ώρας, LocalDay) | M, L |
| **S1-CLS** Ομάδες, live, παρουσίες, video | C4-SPACE, S1-HIER | Γ2, Γ5, Γ6, Γ7 | Group σταθερή/αυτόματη; VideoLink; LiveSession; Attendance, QR check-in, Excuse | Live με 30 συσκευές κρατά κοινή κατάσταση. Πύλη: tests/live_session.js | L, M |
| **TH1-COMM** Ανακοινώσεις και μηνύματα | TH1-NOT, S1-HIER | Θ1, Θ2 | Announcement με προγραμματισμό; Conversation με κανόνες SOCIAL.md | Μήνυμα σε ανήλικο ακολουθεί τους κανόνες γονέα και ιδρύματος. Πύλη: tests/messaging_rules.js | M, M |
| **L4-ICS** Ημερολόγιο ICS | D1-SYL | Λ4 | ICS feed ανά πρόσωπο | Το feed περνά validator iCalendar. Πύλη: tests/ics_feed.js | S, L |
| **S1-ASG** Φόρτος ανάμεσα στα μαθήματα και αυθεντικότητα | A1-ASG, S1-CLS | Ε8, Ε9 | WorkloadCalendar με προειδοποίηση; AuthenticityCheck (προφορικός έλεγχος, όχι proctoring) | Φόρτος πάνω από όριο δίνει προειδοποίηση πριν τη δημοσίευση. Πύλη: tests/homework_load.js | L, M |
| **S1-ASM** ★ Εξετάσεις: τράπεζα, blueprint, παραλλαγές, διευκολύνσεις | S1-ENR, A1-ASG | ΣΤ1, ΣΤ2, ΣΤ3, ΣΤ4, ΣΤ8 | Assessment, ItemBank, Blueprint; VariantPlan (seed, παραμετρικά, ισόμορφα, multistage); Διευκολύνσεις από το προφίλ με σημαία συγκρισιμότητας; Προφορικές και πρακτικές | Δύο μαθητές με διαφορετική παραλλαγή παίρνουν ισοδύναμο blueprint. Πύλη: tests/exam_blueprint.js | XL, H |
| **S1-OFF** Ώρες γραφείου και δημόσιο προφίλ | TH1-COMM, T1-TUT | Θ4, Ι5 | OfficeHours, Booking; PublicProfile | Κράτηση ώρας γραφείου σέβεται το ημερολόγιο. Πύλη: tests/office_hours.js | S, L |
| **LX-EXAM** Διάγνωση μετά την οριστικοποίηση | S1-ASM, LX-DIAG | Ξ30 | Καμία δοκιμή ή βοήθεια πριν την οριστικοποίηση; Αναφορά με ανεξάρτητη και υποστηριζόμενη επίδοση χωριστά | Η διάγνωση ανοίγει μόνο μετά το ScoreFinalised. Πύλη: tests/exam_diagnosis.js | M, M |
| **S1-MARK** ★ Βαθμολόγηση, τυφλή διόρθωση, ενστάσεις, ανάλυση θεμάτων | S1-ASM | ΣΤ5, ΣΤ6, ΣΤ7 | Τυφλή διόρθωση με κωδικούς, ανακάτεμα ανά θέμα; Αποκάλυψη μετά το κλείδωμα (approve); Appeal, Regrade; p-value, διακριτική, point-biserial | Ο διορθωτής δεν βλέπει ταυτότητα πριν το κλείδωμα· κάθε πρόωρη αποκάλυψη καταγράφεται. Πύλη: tests/marking_appeals.js | L, H |
| **S1-GRD** ★ Πρώιμη ειδοποίηση, αναφορές προόδου, κανονικοποίηση, portfolio | G1-BOOK, S1-MARK, L2-AGT | Ζ5, Ζ6, Ζ7, ΣΤ9 | EarlyWarning ως πρόταση; ProgressReport; NormalisationRun με preview (z/T, percentiles, curve, IRT), ωμοί βαθμοί κρατιούνται; Portfolio | Η κανονικοποίηση αναιρείται και οι ωμοί βαθμοί δεν αλλάζουν ποτέ. Πύλη: tests/grades_reports.js | L, M |
| **S1-REP** Αναφορές ιδρύματος, φόρτος καθηγητών, αξιολόγηση μαθημάτων, εξαγωγές | S1-GRD | Κ1, Κ2, Κ3, Κ5 | InstitutionReports; TeacherWorkload; Ανώνυμη CourseEvaluation (ελάχιστο πλήθος); CSV, XLSX-ready rows, OneRoster 1.2 results (xAPI: S1-LRS) | Η ανώνυμη αξιολόγηση δεν εμφανίζεται κάτω από 5 απαντήσεις. Πύλη: tests/school_reports.js | M, M |
| **LX-INST** Συγκεντρωτικά μάθησης ιδρύματος | S1-REP, LX-CLASS | Ξ29 | Κάλυψη στόχων, παρανοήσεις προγράμματος, αποτελεσματικότητα πολιτικών | Καμία κατάταξη εκπαιδευτικών· κελιά κάτω από το ελάχιστο πλήθος κρύβονται. Πύλη: tests/school_learning.js | M, M |
| **S1-LRS** LRS και ευεξία | S1-REP, L2-AGT | Λ3, Μ5 | xAPI 2.0 προς LRS; WellbeingAlert με δρομολόγηση σε άνθρωπο (review) | Η ειδοποίηση ευεξίας δεν φεύγει χωρίς ανθρώπινο έλεγχο. Πύλη: tests/lrs_wellbeing.js | M, H |
| **UI-4** Οθόνες φάσης 4 | S1-REP, S1-LRS, S1-OFF, S1-LIB, S1-SSO, L4-ICS, TH1-COMM, LX-INST, LX-EXAM | Μ4 | Οθόνες σχολείου | axe + 320px + i18n. Πύλη: tests/a11y.js + e2e φάσης 4 | XL, M |

### Φάση 5: Πανεπιστήμιο

| Εργασία | Προαπαιτεί | Κωδικοί | Παραδοτέα | Αποδοχή και πύλη | Μέγεθος, κίνδυνος |
| --- | --- | --- | --- | --- | --- |
| **U1-LTI** LTI 1.3 Advantage | P0-API, S1-SSO | Λ1 | Launch, Deep Linking, AGS, NRPS | Περνά το 1EdTech certification suite. Πύλη: tests/lti_conformance.js | L, H |
| **U1-PROG** Προγράμματα, ECTS, δηλώσεις, CASE | S1-ENR, PD2-PLAN | Β7 | CourseEnrolment, EnrolmentWindow, ECTS; Εισαγωγή πλαισίων CASE 1.1 στα LearningOutcome | Εγγραφή εκτός παραθύρου απορρίπτεται με λόγο. Πύλη: tests/enrol_window.js | L, M |
| **U1-GRAD** ★ Κανόνες αποφοίτησης, audit, what-if, transcript | U1-PROG, S1-GRD | Η1, Η2, Η3 | GraduationRule ως δέντρο; AuditRun, WhatIf; Transcript | Το ίδιο δέντρο δίνει ίδιο αποτέλεσμα σε κάθε έκδοση κανόνα. Πύλη: tests/graduation_rules.js | L, H |
| **C1-CRED** ★ Πιστοποιητικά, OB3, VC 2.0, OID4VCI, ανάκληση | U1-GRAD | Η4, Η5, Η6, Η7 | PDF με QR; OB3, VC 2.0, EDC; Προσφορά σε wallet (OID4VCI 1.0); StatusList ανάκλησης | Το credential επαληθεύεται από εξωτερικό verifier. Πύλη: tests/vc_verify.js | L, H |
| **U1-QA** Εξαγωγή διασφάλισης ποιότητας | S1-REP, U1-GRAD | Κ4 | QualityAssuranceExport | Η εξαγωγή αναπαράγεται ίδια. Πύλη: tests/qa_export.js | S, L |
| **UI-5** ★ Οθόνες φάσης 5 | C1-CRED, U1-LTI, U1-QA | Μ4 | Οθόνες πανεπιστημίου | axe + 320px + i18n. Πύλη: tests/a11y.js + e2e φάσης 5 | L, M |

### Φάση 6: Προχωρημένη επιμόρφωση

| Εργασία | Προαπαιτεί | Κωδικοί | Παραδοτέα | Αποδοχή και πύλη | Μέγεθος, κίνδυνος |
| --- | --- | --- | --- | --- | --- |
| **TD1-SIM** Προχωρημένη επιμόρφωση: τάξη, αναστοχασμός, σύμβουλος, κοινότητα | TD0-BASE, L2-EVAL, PD2-AI | Τ2, Τ4, Τ5 | Προσομοίωση τάξης με εικονικούς μαθητές; Reflection, ReflectionInsight, AdvisorSuggestion; TeacherProgress, PeerObservation, PracticeGroup, TeacherBadge | Ο σύμβουλος προτείνει, δεν βαθμολογεί τον καθηγητή. Πύλη: tests/advisor_proposals.js | XL, M |
| **UI-6** Οθόνες φάσης 6 | TD1-SIM | Μ4 | Οθόνες επιμόρφωσης | axe + 320px + i18n. Πύλη: tests/a11y.js + e2e φάσης 6 | M, L |

### Φάση 7: Συμμόρφωση

| Εργασία | Προαπαιτεί | Κωδικοί | Παραδοτέα | Αποδοχή και πύλη | Μέγεθος, κίνδυνος |
| --- | --- | --- | --- | --- | --- |
| **X1-CONF** ★ Αξιολόγηση συμμόρφωσης και παρακολούθηση μετά τη διάθεση | X1-GATE, UI-5, UI-6 | — | Πλήρης τεχνικός φάκελος; Σχέδιο παρακολούθησης (άρθρα 72–73); Αναφορά σοβαρών περιστατικών | Ο φάκελος καλύπτει κάθε λειτουργία υψηλού κινδύνου πριν τις 2/12/2027. Πύλη: tests/compliance_file.py | M, M |

## Λεπτομέρειες εργασιών

### F0-ADR ADR 010–028 και οδηγός μοτίβων

- Φάση 1, πακέτο F0, ροή εργασίας `architecture`, μέγεθος M, κίνδυνος L.
- Προαπαιτεί: —.
- Contexts: όλα. ADR: 010, 011, 012, 013, 014, 015, 016, 017, 018, 019, 020, 021, 022, 023, 024, 025, 026, 027, 028. Μοτίβα: Hexagonal, Modular monolith.
- Αρχεία: `docs/adr`, `docs/ARCHITECTURE.md`.
- Παραδοτέα: 19 ADR με κατάσταση Accepted (025 τεκμήρια και συνθήκες, 026 οντολογία λαθών, 027 παιδαγωγική στο runtime, 028 μεταγνώση και διαφάνεια προς τον μαθητή); Ενότητα «Ιδρύματα» στο docs/ARCHITECTURE.md.
- Αποδοχή: Κάθε απόφαση του εγγράφου αρχιτεκτονικής έχει ADR· οι ανοιχτές Α1–Α4 γράφονται ως Proposed μέχρι να απαντηθούν.
- Πύλη: tests/adr_index.py: κάθε ADR στο ευρετήριο, μοναδικός αριθμός, κατάσταση έγκυρη
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### F0-OPS Μητρώο λειτουργιών (OperationDescriptor)

- Φάση 1, πακέτο F0, ροή εργασίας `contracts`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `F0-ADR`.
- Contexts: C22. ADR: 011. Μοτίβα: Registry, Command/Query, Specification.
- Αρχεία: `src/contracts/operations`, `src/kernel`.
- Λειτουργίες (2): `ops.describe`, `ops.search`.
- Παραδοτέα: Τύπος OperationDescriptor (kind, input/output JSON Schema 2020-12, scope, oversight, idempotent, sideEffects, costClass, timeoutMs, events, deprecation, examples); Μητρώο με register/describe/search; Πρώτες 10 λειτουργίες: ops.*, jobs.*, platform.get_effective_setting.
- Αποδοχή: Κάθε descriptor περνά JSON Schema validation και κάθε command δηλώνει ≥1 γεγονός.
- Πύλη: tests/ops_registry.js: έγκυροι descriptors, μοναδικά ονόματα, command ⇒ events.length ≥ 1, query ⇒ events κενό
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### F0-RES Περίβλημα αποτελέσματος και κατάλογος σφαλμάτων

- Φάση 1, πακέτο F0, ροή εργασίας `contracts`, μέγεθος M, κίνδυνος L.
- Προαπαιτεί: `F0-OPS`.
- Contexts: C22. ADR: 012, 004. Μοτίβα: Result, Notification.
- Αρχεία: `src/contracts/result`, `src/kernel/errors`.
- Παραδοτέα: OperationResult (data, receipt, reasons, nextActions, warnings, provenance); NoemaError code ↔ failureClass/retryClass/HTTP (RFC 9457).
- Αποδοχή: Κάθε κωδικός NoemaError έχει failureClass, retryClass, HTTP status και ενέργεια πελάτη.
- Πύλη: tests/error_catalog.js: πλήρης χαρτογράφηση, Problem Details round-trip
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### F1-EVT Γεγονότα: φάκελος CloudEvents και schemas

- Φάση 1, πακέτο F1, ροή εργασίας `events`, μέγεθος L, κίνδυνος H.
- Προαπαιτεί: `F0-OPS`.
- Contexts: όλα. ADR: 013. Μοτίβα: Domain events, Transactional outbox, Idempotent receiver.
- Αρχεία: `src/contracts/events`, `src/kernel/events`, `cloud/sql/institutions`.
- Παραδοτέα: Φάκελος CloudEvents 1.0 (tenantid, correlationid, traceparent); Schema ανά γεγονός (209 του καταλόγου ως stubs); Το υπάρχον outbox της συσκευής γράφει τον νέο φάκελο; Συγχώνευση συχνών αλλαγών ανά παράθυρο.
- Αποδοχή: Κάθε γεγονός της συσκευής περνά το schema του και γράφεται στην ίδια συναλλαγή με την αλλαγή.
- Πύλη: tests/event_envelope.js: schemas, φάκελος, διακοπή μετά το commit στο IndexedDB
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### F2-SET Μητρώο ρυθμίσεων, flags, rollout modes

- Φάση 1, πακέτο F2, ροή εργασίας `platform`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `F0-OPS`.
- Contexts: C22. ADR: 016. Μοτίβα: Chain of responsibility, Strategy, Feature toggle.
- Αρχεία: `src/contracts/settings`, `src/features/platform/settings`.
- Λειτουργίες (3): `platform.get_effective_setting`, `platform.set_flag`, `platform.set_setting`.
- Γεγονότα (2): `FlagChanged`, `SettingChanged`.
- Παραδοτέα: Schema ρύθμισης (τύπος, προεπιλογή, επίπεδα, κλείδωμα, εύρος); Resolver platform›tenant›unit›programme›section›group›person με προέλευση; Rollout modes disabled/observe_only/soft_block/hard_block.
- Αποδοχή: Η ενεργή τιμή και η προέλευσή της βγαίνουν σωστά για κάθε συνδυασμό επιπέδων και κλειδωμάτων.
- Πύλη: tests/settings_resolver.js: πίνακας 40 περιπτώσεων, κλείδωμα από ανώτερο επίπεδο, εύρος
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### F0-GEN Γεννήτριες OpenAPI 3.2, MCP, SDK TS, docs

- Φάση 1, πακέτο F0, ροή εργασίας `contracts`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `F0-OPS`, `F0-RES`.
- Contexts: C22. ADR: 011. Μοτίβα: Generator, Facade.
- Αρχεία: `tools/gen`, `src/interfaces`.
- Παραδοτέα: tools/gen/openapi.mjs → dist/openapi.json; tools/gen/mcp.mjs → tool definitions με inputSchema/outputSchema/annotations; tools/gen/sdk-ts.mjs; tools/gen/docs.mjs → docs/api/*.md.
- Αποδοχή: Τα παραγόμενα αρχεία είναι ντετερμινιστικά (ίδια είσοδος ⇒ ίδια bytes) και περνούν τους validators.
- Πύλη: tests/gen_golden.js: golden files για 10 λειτουργίες· openapi lint· MCP tools/list ταξινομημένο
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### F2-PLG Plugin kinds και sandbox

- Φάση 1, πακέτο F2, ροή εργασίας `platform`, μέγεθος M, κίνδυνος H.
- Προαπαιτεί: `F2-SET`, `F0-OPS`.
- Contexts: C22. ADR: 020. Μοτίβα: Plugin, Sandbox, Manifest.
- Αρχεία: `src/plugins`, `src/features/platform/plugins`.
- Λειτουργίες (2): `platform.enable_plugin`, `platform.list_plugins`.
- Γεγονότα (1): `PluginEnabled`.
- Παραδοτέα: Kinds: κλίμακα, ανιχνευτής σήματος, πράκτορας, παραλλαγή, εξαγωγή, πάροχος; Manifest με δικαιώματα; Sandbox (Worker/iframe) για τρίτους.
- Αποδοχή: Plugin χωρίς δικαίωμα δεν φτάνει σε δεδομένα άλλου context.
- Πύλη: tests/plugin_sandbox.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### X1-REC Εγγραφές αποφάσεων πρακτόρων στη συσκευή (AI Act)

- Φάση 1, πακέτο X1, ροή εργασίας `compliance`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `F1-EVT`.
- Contexts: C21. ADR: 023, 024. Μοτίβα: Hash chain, Audit log.
- Αρχεία: `src/features/compliance`, `cloud/sql/institutions`.
- Λειτουργίες (1): `agents.get_decision_record`.
- Παραδοτέα: DecisionRecord για κάθε απόφαση πράκτορα (λόγοι, εκδόσεις, είσοδοι); Εξήγηση στον μαθητή.
- Αποδοχή: Κάθε απόφαση πράκτορα έχει εγγραφή που την εξηγεί και την αναπαράγει.
- Πύλη: tests/decision_records.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### L1-ATT Attempt v2 και ημερολόγιο σημάτων

- Φάση 1, πακέτο L1, ροή εργασίας `learner`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `F0-OPS`, `F1-EVT`, `F2-PLG`.
- Contexts: C13, C14. ADR: 019. Μοτίβα: Event sourcing, Strategy (ανιχνευτές).
- Αρχεία: `src/features/study`, `src/contracts/schemas`, `src/engines/signals`.
- Λειτουργίες (4): `learn.get_signals`, `learn.record_attempt`, `learn.record_mood`, `learn.record_session`.
- Γεγονότα (3): `AttemptRecorded`, `MoodRecorded`, `SessionEnded`.
- Παραδοτέα: Attempt v2 ως επέκταση του answer.given του noema.events/v1 (choice, ms, hints, changes, mode, probe) και νέοι τύποι μόνο για πράξεις του μαθητή (Δ §13.2), με EVENT_INFO, xAPI και μεταναστεύσεις; Ανιχνευτές σημάτων ως plugins (διατήρηση, χρόνος, είδος λάθους, κενά, μεταγνώση, κόπωση, βαρεμάρα); Σήματα ως εκδοσιμένα παράγωγα αρχεία· τα γεγονότα μένουν η πηγή.
- Αποδοχή: Τα σήματα ξαναχτίζονται ίδια από τα γεγονότα (ντετερμινιστικά).
- Πύλη: src/features/study/domain/learner/learner.test.ts (signals_replay: τρεις συνθετικοί μαθητές με γνωστή αλήθεια) + src/composition/learner-ops.test.ts (attempt v2 μέσω του bus) + tests/events_schema
- Μετάβαση: Ο reader v1 μένει· τα παλιά attempts μετατρέπονται στο διάβασμα (upcaster).
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### X1-FILE Τεχνικός φάκελος και DPIA ανά λειτουργία

- Φάση 1, πακέτο X1, ροή εργασίας `compliance`, μέγεθος M, κίνδυνος L.
- Προαπαιτεί: `X1-REC`.
- Contexts: C21. ADR: 024. Μοτίβα: Living documentation.
- Αρχεία: `docs/compliance`.
- Παραδοτέα: Πρότυπο φακέλου (άρθρα 9–17, 27, 72–73); DPIA template; Ενημέρωση σε κάθε πακέτο.
- Αποδοχή: Κάθε πακέτο με λειτουργία υψηλού κινδύνου έχει ενότητα στον φάκελο πριν κλείσει.
- Πύλη: tests/compliance_file.py: κάθε code υψηλού κινδύνου έχει ενότητα
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### L2-MOD Μοντέλο μαθητή L0–L4

- Φάση 1, πακέτο L2, ροή εργασίας `learner`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `L1-ATT`, `F2-SET`.
- Contexts: C15. ADR: 019. Μοτίβα: Stratified layers, Projection, Memento.
- Αρχεία: `src/features/study/model`, `src/engines/learner-model`.
- Λειτουργίες (3): `learn.get_failure_trace`, `learn.get_learner_model`, `learn.rebuild_projection`.
- Γεγονότα (1): `ProjectionRebuilt`.
- Παραδοτέα: Στρώματα L0 γεγονότα → L1 σήματα → L2 κατάσταση → L3 ερμηνεία → L4 σχέδιο, χωρίς εξαρτήσεις προς τα πάνω; Snapshots και rebuild.
- Αποδοχή: Κανένα στρώμα δεν εισάγει ανώτερο (dependency-cruiser).
- Πύλη: src/features/study/domain/learner/learner.test.ts: κανένα στρώμα δεν εισάγει ανώτερο (έλεγχος imports), rebuild = ίδιο αποτέλεσμα, snapshotIsCurrent ανά εκδόσεις
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-ERR Οντολογία λαθών, ετικέτες περιεχομένου, βιβλιοθήκη παρανοήσεων

- Φάση 1, πακέτο LX, ροή εργασίας `learner`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `L1-ATT`.
- Contexts: C15, C6. ADR: 026. Μοτίβα: Registry, Versioned data, Specification.
- Αρχεία: `src/contracts/errors`, `src/features/study/learning/errors`, `src/features/content`, `tools/validate.py`, `tools/CONTENT_SPEC.md`.
- Λειτουργίες (2): `learn.get_misconception_map`, `library.tag_distractor`.
- Γεγονότα (1): `DistractorTagged`.
- Παραδοτέα: ErrorTaxonomy (10 οικογένειες, ~70 υποτύποι + item_defect, interface_barrier, 5 γλώσσες); Crosswalk: οι 13 cats του χάρτη κεφαλαίου → υποτύποι → D01–D21 → διάσταση → τρόπος αποκατάστασης; Κανόνας pipeline: tags δίπλα στο why κάθε επιλογής· κάθε trap.misconception γίνεται εγγραφή της βιβλιοθήκης; Misconception (16 πεδία) στο πακέτο; Έλεγχος «δύο υποθέσεις χωρίς διακριτική άσκηση».
- Αποδοχή: Κάθε υποτύπος έχει οικογένεια, πλαίσιο, priors που αθροίζουν 1 και κάρτα· τα παλιά πακέτα διαβάζονται χωρίς σφάλμα.
- Πύλη: src/contracts/errors/errors.test.ts (ταξινομία και crosswalk) + src/features/content/domain/error_tags.test.ts (distractor.tags, αντίπαλες παρανοήσεις χωρίς διακριτική άσκηση)
- Μετάβαση: Τα παλιά πακέτα μένουν έγκυρα· ετικέτες μόνο ως προτάσεις με έγκριση.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-EVD Τεκμήρια με συνθήκη παρατήρησης

- Φάση 1, πακέτο LX, ροή εργασίας `learner`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `L1-ATT`.
- Contexts: C13, C14. ADR: 025. Μοτίβα: Value object, Event sourcing.
- Αρχεία: `src/features/study/learning/evidence`, `src/engines/learning/evidence`, `src/contracts/schemas`.
- Λειτουργίες (1): `learn.get_evidence`.
- Παραδοτέα: Evidence ως προβολή του υπάρχοντος fold (domain/projections): συνθήκη, οικογένεια, revealed, εγκυρότητα, w ανά learnable (lr); Boss και lightning ως ανεξάρτητα τεκμήρια, νύξεις δραστηριοτήτων ως υποστηριζόμενα; ⚑ ακυρώνει τεκμήριο και ξαναϋπολογίζει.
- Αποδοχή: Κατάκτηση μόνο από ανεξάρτητα τεκμήρια· τρεις ενέργειες σε ένα περιστατικό μετρούν ως ένα.
- Πύλη: src/features/study/domain/learner/learner.test.ts: νύξη ⇒ υποστηριζόμενο, τρεις ενέργειες σε ένα περιστατικό μετρούν ως ένα, ⚑ ακυρώνει τεκμήριο
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### L2-AGT Πράκτορες μαθητή: blackboard, κυβερνήτης, κατάλογος ενεργειών

- Φάση 1, πακέτο L2, ροή εργασίας `agents`, μέγεθος XL, κίνδυνος H.
- Προαπαιτεί: `L2-MOD`, `X1-REC`.
- Contexts: C16. ADR: 019, 024. Μοτίβα: Blackboard, Policy, Proposal/Decision, Circuit breaker.
- Αρχεία: `src/features/agents`, `src/engines/agents`.
- Λειτουργίες (7): `agents.decide_proposal`, `agents.get_blackboard`, `agents.get_session_blueprint`, `agents.list_proposals`, `agents.override`, `agents.plan_session`, `agents.set_rollout_mode`.
- Γεγονότα (4): `AgentDecisionOverridden`, `ProposalDecided`, `RolloutModeSet`, `SessionPlanned`.
- Παραδοτέα: 10 πράκτορες ως plugins με ελάχιστη δύναμη; Proposal → κυβερνήτης (κανόνες, όρια, rollout mode) → Decision → OutcomeMeasured; Σχεδιαστής συνεδρίας (session blueprint); Το LLM γράφει μόνο κείμενο.
- Αποδοχή: Κάθε απόφαση έχει εγγραφή με λόγους και μπορεί να αναιρεθεί από τον άνθρωπο.
- Πύλη: src/features/agents/domain/agents.test.ts: πρόταση εκτός ορίων (δύναμη, manifest, πολιτική) απορρίπτεται, observe_only καταγράφει χωρίς να εφαρμόζει, override καταγράφεται χωρίς να ξαναγράφεται η απόφαση, ίδια γεγονότα ⇒ ίδιες αποφάσεις byte προς byte + src/composition/agents-ops.test.ts (agents.* μέσω του bus)
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-DIAG Ιχνηλάτης υποθέσεων, διακριτικές δοκιμές, εντοπισμός κενού, κλείσιμο

- Φάση 1, πακέτο LX, ροή εργασίας `agents`, μέγεθος XL, κίνδυνος H.
- Προαπαιτεί: `LX-EVD`, `LX-ERR`, `L2-MOD`.
- Contexts: C15, C16. ADR: 026, 019. Μοτίβα: State machine, Strategy, Bayes update.
- Αρχεία: `src/features/study/learning/diagnosis`, `src/engines/learning/diagnosis`.
- Λειτουργίες (4): `learn.answer_probe`, `learn.answer_what_happened`, `learn.explain_hypothesis`, `learn.list_hypotheses`.
- Γεγονότα (2): `ErrorCauseReported`, `ProbeAnswered`.
- Παραδοτέα: Hypothesis με καταστάσεις και επίπεδα στήριξης; ProbeSelector (IG − κόστος) με κανόνες διακοπής; Δυαδική αναζήτηση προαπαιτουμένου; Επανέλεγχος 1/7/21/35 και υποτροπή; Συμφιλίωση κενού και παρανόησης.
- Αποδοχή: Τα fixtures κενού, παρανόησης, ολισθήματος, παρεμβολής δίνουν τη σωστή κατάσταση και παρέμβαση· καμία δοκιμή όταν η παρέμβαση είναι κοινή.
- Πύλη: src/features/study/domain/learner/diagnosis.test.ts: παρανόηση, κενό, ολίσθημα, παρεμβολή, καμία δοκιμή όταν η παρέμβαση είναι κοινή, κλείσιμο και υποτροπή, αναζήτηση προαπαιτουμένου μέσω needs, ίδια γεγονότα ⇒ ίδιες υποθέσεις + src/composition/agents-ops.test.ts
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-META Πρόγραμμα μεταγνώσης, βαθμονόμηση, τρόποι μελέτης, χρονολόγιο

- Φάση 1, πακέτο LX, ροή εργασίας `learner`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `L2-MOD`, `LX-EVD`.
- Contexts: C15. ADR: 028. Μοτίβα: State machine, Progressive disclosure, Projection.
- Αρχεία: `src/features/study/learning/metacog`, `src/engines/learning/metacog`, `library/`.
- Λειτουργίες (5): `learn.choose_study_method`, `learn.get_metacog_profile`, `learn.record_prediction`, `learn.record_reflection`, `learn.set_metacog_stage`.
- Γεγονότα (4): `LearnerReflectionRecorded`, `MetacogStageChanged`, `PredictionRecorded`, `StudyMethodChosen`.
- Παραδοτέα: Στάδια 0–5 με πύλες και σβήσιμο προτροπών; Πακέτο «Μαθαίνω πώς μαθαίνω» (12 μικρομαθήματα, 5 γλώσσες, Q0); Brier, ECE, bias, resolution, JOL, καταλληλότητα βοήθειας; Βαθμονόμηση από τα υπάρχοντα κουμπιά βεβαιότητας (answer.given.conf); Επιλογή τρόπου μελέτης από τους υπάρχοντες τρόπους εξάσκησης και απόδοσή του (όχι loadouts); Μεταγνωστικό χρονολόγιο, προκλήσεις.
- Αποδοχή: Οι μετρήσεις βγαίνουν σωστές σε fixture· οι πύλες ανοίγουν και κλείνουν με τα κριτήρια.
- Πύλη: src/features/study/domain/learner/diagnosis.test.ts: βαθμονόμηση (Brier, ECE, bias, resolution), στάδια και πύλες, τρόποι μελέτης, JOL, χρονολόγιο + src/composition/agents-ops.test.ts + tests/learn_how_to_learn.js (το πακέτο «Μαθαίνω πώς μαθαίνω»: 12 μικρομαθήματα, κεφάλαιο k = μάθημα k, Q0 στα αγγλικά, μεταφράσεις el, ru, de, fr)
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-REM Βιβλιοθήκη αποκατάστασης και τεχνικές αντιπαραβολής

- Φάση 1, πακέτο LX, ροή εργασίας `agents`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `LX-ERR`.
- Contexts: C16, C6. ADR: 026. Μοτίβα: Abstract Factory, Prototype (προρυθμίσεις).
- Αρχεία: `src/features/study/learning/remediation`, `src/engines/learning/remediation`.
- Παραδοτέα: 20 τρόποι αποκατάστασης από υλικό του πακέτου (πίνακες compare, ασκήσεις distinguish και predict, ζεύγη with, σημεία edge, debug playbooks, reveal, mnemonic), LLM μόνο όταν δεν υπάρχει υλικό; Προρυθμίσεις: ελάχιστα ζεύγη, ανασύνθεση, παραγωγική αποτυχία, εμβόλιο, POE, προεξέταση, χρονικές προκλήσεις.
- Αποδοχή: Κάθε υποτύπος έχει ≥1 κάρτα· καμία κάρτα δεν δίνει τη λύση της άσκησης που απέτυχε.
- Πύλη: src/features/study/domain/learner/diagnosis.test.ts: κάθε υποτύπος έχει κάρτα με υλικό του πακέτου, η άσκηση που απέτυχε δεν χρησιμοποιείται ποτέ, τεχνικές αντιπαραβολής (ελάχιστα ζεύγη, ανακάτεμα, POE, refutation)
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### L2-EVAL Αξιολόγηση πρακτόρων και βρόχος αποτελέσματος

- Φάση 1, πακέτο L2, ροή εργασίας `agents`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `L2-AGT`.
- Contexts: C16. ADR: 019, 024. Μοτίβα: Outcome loop, Shadow mode.
- Αρχεία: `src/features/agents/eval`, `tests/fixtures/agents`.
- Λειτουργίες (1): `agents.get_outcomes`.
- Παραδοτέα: Μετρική επιτυχίας ανά πράκτορα; Shadow σύγκριση πριν από soft_block.
- Αποδοχή: Ένας πράκτορας περνά σε soft_block μόνο με μετρημένη βελτίωση στο fixture.
- Πύλη: src/features/agents/domain/agents.test.ts: μέτρα μετά την απόφαση, σύγκριση με τη σκιά (observe_only), προώθηση μόνο με μετρημένο όφελος σε αρκετές περιπτώσεις
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-FB Συνθέτης ανατροφοδότησης και αυτοεξήγηση

- Φάση 1, πακέτο LX, ροή εργασίας `learner`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `LX-EVD`, `LX-REM`.
- Contexts: C16, C14. ADR: 025. Μοτίβα: Strategy ανά μορφή, Template method.
- Αρχεία: `src/features/study/learning/feedback`, `src/ui/study`.
- Λειτουργίες (2): `learn.request_hint`, `learn.submit_self_explanation`.
- Γεγονότα (2): `HintUsed`, `SelfExplanationGiven`.
- Παραδοτέα: 13 μορφές με πίνακα επιλογής; Νύξεις H0–H5 ως συνθήκη τεκμηρίου; 4 επίπεδα αποκάλυψης, feedforward; 14 μορφές αυτοεξήγησης χωρίς πληκτρολόγηση.
- Αποδοχή: Λάθος με υψηλή βεβαιότητα δίνει αναλυτική εξήγηση· επιτυχία μετά από H4 ακολουθείται από ανεξάρτητη άσκηση.
- Πύλη: src/features/study/domain/learner/diagnosis.test.ts: λάθος με υψηλή βεβαιότητα ⇒ αναλυτική εξήγηση, επιτυχία μετά από H4 ⇒ ανεξάρτητη άσκηση, νύξεις μετά από χρόνο σκέψης, αυτοεξήγηση D06/D07 + src/composition/agents-ops.test.ts
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-MCP Εργαλεία MCP μάθησης και Claude ως καθρέφτης

- Φάση 1, πακέτο LX, ροή εργασίας `agents`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `LX-DIAG`, `LX-META`, `X1-REC`.
- Contexts: C16, C22. ADR: 011, 024. Μοτίβα: Facade, Schema-validated LLM output.
- Αρχεία: `src/connector`, `src/features/agents/mirror`.
- Λειτουργίες (1): `agents.explain_decision`.
- Παραδοτέα: get_learner_model, get_failure_trace, explain_hypothesis, get_metacog_profile, explain_decision; Ασκήσεις του tutor ως tutor.exercise_graded στο ημερολόγιο; Ρόλοι καθρέφτη χωρίς λύσεις.
- Αποδοχή: Τα εργαλεία δίνουν μόνο ό,τι επιτρέπει το grant· η έξοδος του LLM περνά schema.
- Πύλη: src/connector/tools/learning.test.ts (noema_learning: σελίδες, όψεις, χωρίς λύσεις ή πιθανότητες· βαθμοί του tutor ως tutor.exercise_graded)
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-PED0 Παιδαγωγική πολιτική αυτομελέτης (πρότυπο «Αυτομελέτη noema»)

- Φάση 1, πακέτο LX, ροή εργασίας `agents`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `L2-AGT`, `F2-SET`.
- Contexts: C17, C16. ADR: 027. Μοτίβα: Policy, Strategy.
- Αρχεία: `src/engines/learning/pedagogy`, `src/features/study/learning/session`.
- Παραδοτέα: Προεπιλεγμένα bindings για ανάκληση, διάστημα, ανακάτεμα, υπερδιόρθωση, μεταγνώση, σκαλωσιά; Απαντήσεις ερωτηματολογίου tutor ως όροι.
- Αποδοχή: Η συνεδρία αυτομελέτης ακολουθεί τα bindings και εξηγεί ποιος όρος οδήγησε σε κάθε κίνηση.
- Πύλη: src/features/agents/domain/agents.test.ts: κάθε ενέργεια δικαιολογείται από binding της πολιτικής noema-self-study@1.0.0, οι απαντήσεις του tutor ως όροι, κάθε βήμα της συνεδρίας λέει ποιος όρος το οδήγησε
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-PROG Πρόοδος μαθητή, κριτήρια κατάκτησης, διαφάνεια

- Φάση 1, πακέτο LX, ροή εργασίας `learner`, μέγεθος M, κίνδυνος L.
- Προαπαιτεί: `LX-DIAG`, `LX-META`.
- Contexts: C15. ADR: 025, 028. Μοτίβα: CQRS read model, Filter at source.
- Αρχεία: `src/features/study/learning/progress`.
- Λειτουργίες (1): `learn.get_progress`.
- Παραδοτέα: Καρτέλες στην υπάρχουσα Πρόοδο: προφίλ δεξιοτήτων, χρονολόγιο, τα λάθη μου, διατήρηση από FSRS, εβδομαδιαία σύνοψη; Κατάσταση ανά learnable στις «Πληροφορίες» του κεφαλαίου και ανά βήμα στον χάρτη του Roadmap; Κριτήρια κατάκτησης → πρόταση τεστ επιπέδου; Ορατότητα: ο μαθητής πρώτος.
- Αποδοχή: «Χρειάζεται δοκιμή» όπου λείπει κάλυψη· καμία υπόθεση δεν φεύγει χωρίς share contract.
- Πύλη: src/composition/agents-ops.test.ts (learn.get_progress) + src/composition/learner-loop.test.ts + src/ui/test/learning.test.ts (καρτέλες Προόδου)
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-SESS Συνθέτης συνεδρίας, γιατί αυτό, κατάσταση ανά πλαίσιο

- Φάση 1, πακέτο LX, ροή εργασίας `agents`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `L2-AGT`, `LX-DIAG`.
- Contexts: C16, C15. ADR: 019, 027. Μοτίβα: Builder, Strategy, Explainable scoring.
- Αρχεία: `src/features/study/learning/session`, `src/engines/learning/planner`, `src/features/study/domain/session.ts`.
- Λειτουργίες (2): `agents.choose_alternative`, `agents.get_next_activity`.
- Γεγονότα (1): `AlternativeChosen`.
- Παραδοτέα: SessionBlueprint με φάσεις και δύο λωρίδες, πάνω στους υπάρχοντες γύρους (statechart, «↻ άλλη γωνία» από την υπόθεση), ανοίγει από το «Συνέχεια» του Today; Κινήσεις με έναυσμα και δύναμη; «Γιατί αυτό» και 2–3 εναλλακτικές; FSRS ή HLR ανά τύπο κάρτας, κατάσταση ανά πλαίσιο; Placement και επιστροφή μετά από απουσία.
- Αποδοχή: Ίδια γεγονότα και έκδοση πολιτικής δίνουν ίδια συνεδρία· κάθε πρόταση έχει λόγο.
- Πύλη: src/features/agents/domain/agents.test.ts (σχέδιο συνεδρίας, επιστροφή μετά από απουσία, τέλος συνεδρίας) + src/composition/agents-ops.test.ts (get_next_activity, choose_alternative, explain_decision) + src/composition/learner-loop.test.ts (στη συσκευή)
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-WELL Κατάσταση κόπωσης και βαρεμάρας, προϋπολογισμός παρεμβάσεων, κίνητρο

- Φάση 1, πακέτο LX, ροή εργασίας `agents`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `L2-AGT`.
- Contexts: C16, C15. ADR: 019, 028. Μοτίβα: Circuit breaker, Rules.
- Αρχεία: `src/features/study/learning/wellbeing`, `src/engines/learning/agents/wellbeing`.
- Λειτουργίες (2): `learn.set_quiet_mode`, `learn.use_streak_freeze`.
- Γεγονότα (2): `QuietModeSet`, `StreakFrozen`.
- Παραδοτέα: CognitiveState μόνο από συμπεριφορά; InterventionBudget, ήσυχη λειτουργία; Πάγωμα σερί, δείκτης διατήρησης, ορόσημα.
- Αποδοχή: Η 4η παρέμβαση σε συνεδρία αναβάλλεται· κανένα κείμενο ενοχής.
- Πύλη: src/features/agents/domain/agents.test.ts: η 4η παρέμβαση αναβάλλεται, ήσυχη λειτουργία και ώρες ησυχίας αναβάλλουν + src/composition/agents-texts.test.ts: κανένα κείμενο ενοχής, βιασύνης ή φόβου απώλειας + src/composition/agents-ops.test.ts: πάγωμα σερί
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-OUT Αξιολόγηση παρεμβάσεων και ανατροφοδότησης

- Φάση 1, πακέτο LX, ροή εργασίας `agents`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `L2-EVAL`, `LX-FB`.
- Contexts: C16. ADR: 019, 024. Μοτίβα: Shadow mode, Guardrail metrics.
- Αρχεία: `src/features/study/learning/outcomes`, `src/engines/learning/outcomes`.
- Λειτουργίες (1): `agents.compare_interventions`.
- Παραδοτέα: Προδηλωμένο μέτρο ανά παρέμβαση; Αποτελεσματικότητα ανατροφοδότησης (5 ερωτήματα); Μέτρα-φύλακες.
- Αποδοχή: Πολιτική που βελτιώνει την έκβαση αλλά αυξάνει την εγκατάλειψη δεν προωθείται.
- Πύλη: src/features/agents/domain/agents.test.ts: πολιτική που βελτιώνει την έκβαση αλλά αυξάνει την εγκατάλειψη δεν προωθείται, 5 ερωτήματα αποτελεσματικότητας ανατροφοδότησης, σύγκριση παρεμβάσεων με διάστημα 95 %
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-UI1 Οθόνες φάσης 1: συνεδρία, ανατροφοδότηση, πρόοδος, μεταγνώση, ήσυχο πάνελ

- Φάση 1, πακέτο UI, ροή εργασίας `ui`, μέγεθος XL, κίνδυνος M.
- Προαπαιτεί: `LX-SESS`, `LX-FB`, `LX-PROG`, `LX-META`, `LX-WELL`.
- Contexts: όλα. ADR: 002. Μοτίβα: Lit components, i18n.
- Αρχεία: `src/ui`, `i18n`.
- Παραδοτέα: Μέσα στις υπάρχουσες οθόνες, χωρίς νέες: Today (συνεδρία, «γιατί αυτό»), γύρος (νύξεις, επίπεδα αποκάλυψης, «τι έγινε;»), γυμναστήριο λαθών ανά μοτίβο, καρτέλες Προόδου, στάδια μεταγνώσης, ήσυχο πάνελ πρακτόρων.
- Αποδοχή: axe + 320px + i18n (en, el, ru, de, fr).
- Πύλη: src/ui/test/learning.test.ts (Today: επόμενο βήμα, «γιατί αυτό», εναλλακτικές, πρόβλεψη· Πρόοδος: καρτέλες, στάδια) + src/composition/learner-loop.test.ts + src/features/study/ui/test/helps.test.ts (γύρος: νύξεις ένα επίπεδο τη φορά, «τι έγινε;»· γυμναστήριο λαθών ανά μοτίβο) + src/composition/learner-door.test.ts + src/composition/shell/learner-ui.test.ts (το μικρομάθημα ανοίγει το κεφάλαιό του)
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### F3-OBS Παρατηρησιμότητα: OpenTelemetry και SLO

- Φάση 2, πακέτο F3, ροή εργασίας `platform`, μέγεθος M, κίνδυνος L.
- Προαπαιτεί: `F0-OPS`.
- Contexts: C22. ADR: 022. Μοτίβα: Telemetry port, Correlation id.
- Αρχεία: `deploy/observability`, `src/adapters/otel`, `src/kernel/trace`, `src/ports/telemetry`.
- Παραδοτέα: Traces/metrics/logs με traceparent σε HTTP και _meta σε MCP; Πίνακες Grafana, SLO ανά λειτουργία; Καμία προσωπική πληροφορία σε attributes.
- Αποδοχή: Ένα αίτημα φαίνεται από τον browser μέχρι το worker με ένα trace.
- Πύλη: src/composition/api.test.ts (telemetry_pii): απαγορευμένα πεδία δεν φτάνουν στον exporter· src/adapters/otel/otel.test.ts
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### F1-DSP Server outbox, inbox, dispatcher με pgmq

- Φάση 2, πακέτο F1, ροή εργασίας `events`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `F1-EVT`.
- Contexts: C22, C20. ADR: 013, 030. Μοτίβα: Publish–subscribe, Queue-based load leveling.
- Αρχεία: `cloud/sql/institutions`, `src/adapters/memory/dispatch`, `src/adapters/postgres`, `src/features/platform/application/dispatch`, `src/features/platform/dispatch`, `src/ports/dispatch`, `tools/gen`.
- Παραδοτέα: Πίνακες outbox/inbox ανά context στον server; Μητρώο συνδρομητών (context, projection, webhook); Ουρά μόνο με συνδρομητή, αλλιώς μένει στο outbox; Καθαρισμός outbox με τη διατήρηση; AsyncAPI 3.0 από τα schemas.
- Αποδοχή: Γεγονός χωρίς συνδρομητή δεν μπαίνει σε ουρά· με συνδρομητή φτάνει μία φορά λογικά.
- Πύλη: src/composition/noema-worker.test.ts (dispatch): 0 μηνύματα χωρίς συνδρομητή, 1 με έναν, retry με backoff, dead-letter
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### P0-API noema-api: composition root HTTP + MCP

- Φάση 2, πακέτο P0, ροή εργασίας `platform`, μέγεθος L, κίνδυνος H.
- Προαπαιτεί: `F0-GEN`, `F1-DSP`, `F3-OBS`.
- Contexts: C22. ADR: 017, 029. Μοτίβα: Composition root, Adapter.
- Αρχεία: `src/adapters/jwt`, `src/adapters/memory/rate-limiter`, `src/composition/api`, `src/contracts/operations/transport`, `src/interfaces`, `src/interfaces/http`, `src/interfaces/mcp`, `src/ports/rate-limit`.
- Παραδοτέα: HTTP router από το μητρώο (ETag/If-Match, Idempotency-Key, 202 jobs, cursor, RateLimit, Deprecation/Sunset); MCP 2026-07-28 stateless με structuredContent; Health/readiness.
- Αποδοχή: Η ίδια λειτουργία δίνει ίδιο αποτέλεσμα από HTTP και MCP.
- Πύλη: src/composition/api.test.ts (api_parity): ≥ 10 λειτουργίες, HTTP ≡ MCP
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### I1-TEN Tenants, memberships και RLS

- Φάση 2, πακέτο I1, ροή εργασίας `identity`, μέγεθος L, κίνδυνος H.
- Προαπαιτεί: `P0-API`.
- Contexts: C1, C2. ADR: 014. Μοτίβα: Multi-tenancy, Row-level security.
- Αρχεία: `src/features/identity`, `src/features/org`, `cloud/sql/institutions`.
- Λειτουργίες (5): `iam.list_my_memberships`, `iam.switch_membership`, `org.create_tenant`, `org.get_tenant`, `org.update_tenant`.
- Γεγονότα (3): `MembershipChanged`, `TenantCreated`, `TenantUpdated`.
- Παραδοτέα: Tenant με προεπιλογές ανά τύπο (Abstract Factory); Person, Membership, εναλλαγή; tenant_id + RLS σε κάθε πίνακα.
- Αποδοχή: Κανένα query δεν βλέπει γραμμή άλλου tenant.
- Πύλη: tests/rls_isolation.py: κάθε πίνακας, κάθε ρόλος, διασταυρωμένα tenants
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### P0-HOOK Webhooks (Standard Webhooks)

- Φάση 2, πακέτο P0, ροή εργασίας `integrations`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `F1-DSP`, `P0-API`.
- Contexts: C20. ADR: 013, 021. Μοτίβα: Publish–subscribe, Signature.
- Αρχεία: `src/features/integrations/webhooks`.
- Λειτουργίες (4): `hooks.list`, `hooks.replay`, `hooks.subscribe`, `hooks.unsubscribe`.
- Γεγονότα (3): `WebhookReplayed`, `WebhookSubscribed`, `WebhookUnsubscribed`.
- Παραδοτέα: Συνδρομή, υπογραφή, retry, replay.
- Αποδοχή: Υπογραφή επαληθεύεται· replay ξαναστέλνει ίδιο id.
- Πύλη: tests/webhooks.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### P0-WRK noema-worker: jobs, dispatcher, πράκτορες ιδρύματος

- Φάση 2, πακέτο P0, ροή εργασίας `platform`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `P0-API`.
- Contexts: C22. ADR: 017, 030. Μοτίβα: Worker, Saga, Checkpoint.
- Αρχεία: `src/composition/noema-worker`, `src/composition/worker`, `src/features/platform/application/jobs`, `src/features/platform/jobs`, `src/ports/jobs`, `src/ports/sql`.
- Λειτουργίες (3): `jobs.cancel`, `jobs.get`, `jobs.list`.
- Γεγονότα (1): `JobCancelled`.
- Παραδοτέα: Εκτέλεση jobs με checkpoints και ακύρωση; pg_cron για προγραμματισμένα; Graceful shutdown.
- Αποδοχή: Job που κόβεται στη μέση συνεχίζει από το checkpoint.
- Πύλη: src/composition/noema-worker.test.ts (jobs_resume)
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### I1-AUTHZ authorize(): RBAC + ReBAC + ABAC και παραγόμενη RLS

- Φάση 2, πακέτο I1, ροή εργασίας `identity`, μέγεθος L, κίνδυνος H.
- Προαπαιτεί: `I1-TEN`.
- Contexts: C1. ADR: 015. Μοτίβα: Policy decision point, Specification.
- Αρχεία: `src/features/identity/authz`, `cloud/sql/institutions`.
- Λειτουργίες (4): `iam.create_service_principal`, `iam.disable_service_principal`, `iam.issue_grant`, `iam.list_roles`.
- Γεγονότα (3): `GrantIssued`, `ServicePrincipalCreated`, `ServicePrincipalDisabled`.
- Παραδοτέα: Ενσωματωμένοι ρόλοι; Σχέσεις (teacher_of, guardian_of, co_teacher); explain_access.
- Αποδοχή: Κάθε λειτουργία ελέγχεται από authorize() και η RLS παράγεται από τους ίδιους κανόνες.
- Πύλη: tests/authz_matrix.js: ρόλος × λειτουργία × σχέση
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### O1-ORG Οργάνωση ενός επιπέδου

- Φάση 2, πακέτο O1, ροή εργασίας `org`, μέγεθος S, κίνδυνος L.
- Προαπαιτεί: `I1-TEN`.
- Contexts: C2. ADR: 010. Μοτίβα: Aggregate.
- Αρχεία: `src/features/org`.
- Λειτουργίες (3): `org.get_settings`, `org.get_setup`, `org.update_settings`.
- Γεγονότα (1): `OrgSettingsChanged`.
- Παραδοτέα: Μονάδα ενός επιπέδου για ιδιαίτερο/φροντιστήριο.
- Αποδοχή: Ιδιαίτερος με 5 μαθητές στήνεται σε <5 λεπτά.
- Πύλη: tests/org_small.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### P0-DEP Helm charts και CI deploy στο cluster

- Φάση 2, πακέτο P0, ροή εργασίας `platform`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `P0-API`, `P0-WRK`.
- Contexts: C22. ADR: 017. Μοτίβα: Infrastructure as code.
- Αρχεία: `deploy/helm`, `.github/workflows`.
- Παραδοτέα: Charts noema-api/noema-worker; Secrets, HPA, PDB, NetworkPolicy; Backups WAL-G/pgBackRest + PITR.
- Αποδοχή: Deploy σε staging namespace και rollback με ένα βήμα.
- Πύλη: Staging smoke test στο CI
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### X1-AUD Αρχείο ενεργειών με αλυσίδα hash και ουρές εποπτείας

- Φάση 2, πακέτο X1, ροή εργασίας `compliance`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `F1-DSP`, `I1-TEN`.
- Contexts: C21. ADR: 023, 024. Μοτίβα: Hash chain, Audit log.
- Αρχεία: `src/features/compliance`, `cloud/sql/institutions`.
- Λειτουργίες (4): `audit.search`, `audit.verify_chain`, `audit.list_oversight`, `audit.decide_oversight`.
- Γεγονότα (1): `OversightDecided`.
- Παραδοτέα: AuditEntry με αλυσίδα hash; Ουρές εποπτείας review/approve στον server.
- Αποδοχή: Αλλοίωση μιας εγγραφής εντοπίζεται από τον έλεγχο αλυσίδας.
- Πύλη: tests/audit_chain.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### E1-INV Προσκλήσεις και εγγραφή σε τμήμα

- Φάση 2, πακέτο E1, ροή εργασίας `enrolment`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `I1-AUTHZ`, `O1-ORG`, `F1-DSP`.
- Contexts: C3. ADR: 018. Μοτίβα: State machine, Idempotent receiver.
- Αρχεία: `src/features/enrolment`.
- Λειτουργίες (4): `enrol.accept_invitation`, `enrol.create_invitation`, `enrol.get_invitation`, `enrol.revoke_invitation`.
- Γεγονότα (3): `InvitationAccepted`, `InvitationCreated`, `InvitationRevoked`.
- Παραδοτέα: Σύνδεσμος, κωδικός, QR; Αποδοχή ⇒ Membership + Enrolment.
- Αποδοχή: Η ίδια πρόσκληση δεν δημιουργεί διπλή εγγραφή.
- Πύλη: tests/invite_accept.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### I1-CONS Συναίνεση γονέα και DPA

- Φάση 2, πακέτο I1, ροή εργασίας `compliance`, μέγεθος M, κίνδυνος H.
- Προαπαιτεί: `I1-TEN`, `X1-AUD`.
- Contexts: C1, C21. ADR: 023. Μοτίβα: Versioned consent.
- Αρχεία: `src/features/identity/consent`, `src/features/compliance`.
- Λειτουργίες (6): `audit.get_dpa`, `audit.sign_dpa`, `iam.get_consents`, `iam.record_consent`, `iam.request_guardian_consent`, `iam.withdraw_consent`.
- Γεγονότα (4): `ConsentRecorded`, `ConsentWithdrawn`, `DpaSigned`, `GuardianConsentRequested`.
- Παραδοτέα: Consent ανά σκοπό και έκδοση κειμένου; Υπογραφή DPA ανά ίδρυμα.
- Αποδοχή: Απόσυρση συναίνεσης σταματά την επεξεργασία στο επόμενο γεγονός.
- Πύλη: tests/consent_withdraw.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### M2-RET Διατήρηση, εξαγωγή και διαγραφή δεδομένων

- Φάση 2, πακέτο X1, ροή εργασίας `compliance`, μέγεθος L, κίνδυνος H.
- Προαπαιτεί: `I1-TEN`, `X1-AUD`.
- Contexts: C21. ADR: 023. Μοτίβα: Saga, Crypto-shredding.
- Αρχεία: `src/features/compliance/retention`.
- Λειτουργίες (3): `audit.get_request`, `audit.request_erasure`, `audit.request_export`.
- Γεγονότα (2): `DataExportRequested`, `ErasureRequested`.
- Παραδοτέα: RetentionPolicy ανά κατηγορία; Saga διαγραφής σε όλα τα contexts; Εξαγωγή δεδομένων.
- Αποδοχή: Η διαγραφή φτάνει σε κάθε context και αφήνει μόνο ανωνυμοποιημένα συγκεντρωτικά.
- Πύλη: tests/erasure_saga.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### C4-SPACE Χώρος τάξης

- Φάση 2, πακέτο C4, ροή εργασίας `classroom`, μέγεθος M, κίνδυνος L.
- Προαπαιτεί: `E1-INV`.
- Contexts: C4. ADR: 010. Μοτίβα: Aggregate, Read model.
- Αρχεία: `src/features/classroom`.
- Λειτουργίες (4): `class.attach_roadmap`, `class.create_space`, `class.get_stream`, `class.post`.
- Γεγονότα (3): `ClassPostCreated`, `ClassRoadmapAttached`, `ClassSpaceCreated`.
- Παραδοτέα: ClassSpace (ροή, υλικό, φάκελος vault, Roadmaps).
- Αποδοχή: Μαθητής βλέπει μόνο τις τάξεις του.
- Πύλη: tests/classspace.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### E1-SHARE Κοινή προβολή ανά εγγραφή (share contract)

- Φάση 2, πακέτο E1, ροή εργασίας `learner`, μέγεθος L, κίνδυνος H.
- Προαπαιτεί: `E1-INV`, `L1-ATT`.
- Contexts: C13, C3. ADR: 018. Μοτίβα: Contract, Filter at source.
- Αρχεία: `src/features/study/share`, `src/features/enrolment`.
- Λειτουργίες (4): `enrol.export_my_learning`, `enrol.portability_preview`, `learn.get_share_contract`, `learn.set_share_contract`.
- Γεγονότα (2): `LearningExportRequested`, `ShareContractChanged`.
- Παραδοτέα: 5 βήματα του share contract; Φίλτρο στη συσκευή πριν το outbox; Portability: ο μαθητής κρατά το ιστορικό του.
- Αποδοχή: Κανένα γεγονός εκτός contract δεν φτάνει στον server.
- Πύλη: tests/share_contract.js: 20 γεγονότα, μόνο τα επιτρεπτά φεύγουν
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### TH1-NOT Ειδοποιήσεις (υποδομή)

- Φάση 2, πακέτο TH1, ροή εργασίας `communication`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `E1-INV`, `F1-DSP`.
- Contexts: C11. ADR: 010. Μοτίβα: Observer, Outbox.
- Αρχεία: `src/features/communication/notify`.
- Λειτουργίες (2): `comm.get_notifications`, `comm.set_preferences`.
- Γεγονότα (1): `NotificationPreferencesSet`.
- Παραδοτέα: NotificationPreference, Delivery, Web Push/SMTP; Ήσυχες ώρες.
- Αποδοχή: Ήσυχες ώρες τηρούνται ανά ζώνη ώρας.
- Πύλη: tests/notifications_quiet.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### A1-ASG Εργασίες, υποβολές, ρουμπρίκες, ομαδικές

- Φάση 2, πακέτο A1, ροή εργασίας `assignments`, μέγεθος XL, κίνδυνος M.
- Προαπαιτεί: `E1-INV`, `C4-SPACE`.
- Contexts: C7. ADR: 010. Μοτίβα: Factory, State machine, Strategy (late policy).
- Αρχεία: `src/features/assignments`.
- Λειτουργίες (22): `assign.assign_peer_reviews`, `assign.comment_inline`, `assign.create_from_bank`, `assign.create_from_pack`, `assign.draft_from_lesson`, `assign.form_groups`, `assign.get_due_for`, `assign.get_feedback`, `assign.get_peer_feedback`, `assign.get_submission`, `assign.grade_with_rubric`, `assign.grant_extension`, `assign.list_assignees`, `assign.preview`, `assign.publish`, `assign.request_resubmission`, `assign.set_late_policy`, `assign.set_variant_for`, `assign.start_submission`, `assign.submit`, `assign.submit_peer_review`, `assign.upload_part`.
- Γεγονότα (15): `AssignmentCreated`, `AssignmentDrafted`, `AssignmentPublished`, `AssignmentVariantSet`, `ExtensionGranted`, `GroupsFormed`, `InlineCommentAdded`, `LatePolicySet`, `PartUploaded`, `PeerReviewSubmitted`, `PeerReviewsAssigned`, `ResubmissionRequested`, `SubmissionGraded`, `SubmissionReceived`, `SubmissionStarted`.
- Παραδοτέα: Ανάθεση από πακέτο/τράπεζα/AI (review); Παραλήπτες, παραλλαγές, προθεσμίες, παρατάσεις; Υποβολή αρχείου/φωτογραφίας/ήχου; Ρουμπρίκα, σχόλια, επανυποβολή; GroupSubmission, PeerReview.
- Αποδοχή: Υποβολή offline συγχρονίζεται μία φορά και κρατά τη σωστή ώρα.
- Πύλη: tests/submission_offline.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-CLASS Εικόνα τάξης, παρατηρήσεις, αντίθετο τεκμήριο, διαφωνία

- Φάση 2, πακέτο LX, ροή εργασίας `analytics`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `C4-SPACE`, `E1-SHARE`, `LX-DIAG`, `P0-API`.
- Contexts: C19, C13, C15. ADR: 018, 026. Μοτίβα: Read model, k-anonymity, Command.
- Αρχεία: `src/features/analytics/class`, `src/features/classroom`.
- Λειτουργίες (7): `learn.add_counter_evidence`, `learn.disagree`, `learn.record_teacher_observation`, `learn.request_reestimate`, `plan.add_reteach`, `report.get_class_insight`, `report.get_class_misconception_map`.
- Γεγονότα (5): `CounterEvidenceAdded`, `DisagreementRecorded`, `ReestimateRequested`, `ReteachAdded`, `TeacherObservationRecorded`.
- Παραδοτέα: ClassInsight (4 ερωτήσεις), χάρτης παρανοήσεων, ομάδες, μάθημα ανατροφοδότησης; Παρατήρηση 2 πατημάτων, αντίθετο τεκμήριο, επανεκτίμηση, διαφωνία.
- Αποδοχή: Κελί με λιγότερους από 5 μαθητές δεν φαίνεται· αντίθετο τεκμήριο αλλάζει την υπόθεση με DecisionRecord.
- Πύλη: tests/class_insight.js + tests/counter_evidence.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-QUAL Ποιότητα περιεχομένου από τα λάθη

- Φάση 2, πακέτο LX, ροή εργασίας `analytics`, μέγεθος M, κίνδυνος L.
- Προαπαιτεί: `E1-SHARE`, `LX-ERR`, `P0-WRK`.
- Contexts: C6, C19. ADR: 026. Μοτίβα: Read model, Job.
- Αρχεία: `src/features/content/quality`.
- Λειτουργίες (1): `library.get_distractor_stats`.
- Παραδοτέα: DistractorStats, αρνητική διάκριση, διαρροή, ύποπτα αποσπάσματα.
- Αποδοχή: Απόσπασμα που διαλέγουν οι καλύτεροι σημαίνεται και τα τεκμήρια επανυπολογίζονται.
- Πύλη: tests/distractor_stats.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### T1-TUT Ιδιαίτερος: πελάτες, κρατήσεις, χρεώσεις, αναφορά γονέα

- Φάση 2, πακέτο T1, ροή εργασίας `tutoring`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `E1-INV`, `TH1-NOT`.
- Contexts: C12, C19. ADR: 010. Μοτίβα: Aggregate, Policy (ακύρωση).
- Αρχεία: `src/features/tutoring`.
- Λειτουργίες (16): `tutor.add_client`, `tutor.add_package`, `tutor.book`, `tutor.cancel`, `tutor.find_slots`, `tutor.get_balance`, `tutor.get_calendar`, `tutor.get_client`, `tutor.get_report`, `tutor.note`, `tutor.preview_progress_report`, `tutor.record_charge`, `tutor.record_payment`, `tutor.refund`, `tutor.send_progress_report`, `tutor.set_availability`.
- Γεγονότα (11): `BookingCancelled`, `BookingConfirmed`, `ChargeRecorded`, `ClientAdded`, `ClientNoteAdded`, `PaymentPending`, `PaymentRecorded`, `RefundRecorded`, `ReportPreviewed`, `ReportSent`, `TutorAvailabilitySet`.
- Παραδοτέα: Client, ClientNote; Availability, Booking, CancellationPolicy; LessonPackage, Charge (καταγραφή); Αναφορά γονέα.
- Αποδοχή: Διπλή κράτηση της ίδιας ώρας απορρίπτεται.
- Πύλη: tests/booking_conflict.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### X1-GATE Πύλη συμμόρφωσης πριν από το πρώτο ίδρυμα

- Φάση 2, πακέτο X1, ροή εργασίας `compliance`, μέγεθος M, κίνδυνος H.
- Προαπαιτεί: `X1-FILE`, `X1-AUD`, `I1-CONS`, `M2-RET`, `E1-SHARE`.
- Contexts: C21. ADR: 023, 024. Μοτίβα: Release gate.
- Αρχεία: `docs/compliance`.
- Παραδοτέα: Χαρτογράφηση κινδύνου των λειτουργιών της φάσης 2; DPIA, DPA, αρχείο δραστηριοτήτων, οδηγίες χρήσης; Ανθρώπινη εποπτεία και καταγραφή ενεργές.
- Αποδοχή: Κανένα ίδρυμα δεν ενεργοποιείται πριν κλείσει η πύλη· οι επόμενες φάσεις ενημερώνουν τον φάκελο για ό,τι προσθέτουν.
- Πύλη: tests/compliance_file.py: κάθε λειτουργία της φάσης 2 έχει ενότητα και DPIA
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### A1-BOARD Πίνακας εκκρεμοτήτων

- Φάση 2, πακέτο A1, ροή εργασίας `analytics`, μέγεθος S, κίνδυνος L.
- Προαπαιτεί: `A1-ASG`.
- Contexts: C19. ADR: 010. Μοτίβα: CQRS read model.
- Αρχεία: `src/features/analytics/pending`.
- Λειτουργίες (1): `report.get_pending_work`.
- Παραδοτέα: PendingWorkBoard ανά ρόλο.
- Αποδοχή: Ο πίνακας ενημερώνεται σε <5 s από την υποβολή.
- Πύλη: tests/pending_board.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### G1-BOOK Βαθμολόγιο, κλίμακες, πρόοδος στόχων

- Φάση 2, πακέτο G1, ροή εργασίας `gradebook`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `A1-ASG`.
- Contexts: C9, C15, C19. ADR: 010, 020. Μοτίβα: Strategy (κλίμακα ως plugin), Projection.
- Αρχεία: `src/features/gradebook`.
- Λειτουργίες (7): `grade.convert`, `grade.define_categories`, `grade.define_scale`, `grade.get_gradebook`, `grade.lock_period`, `grade.record`, `report.get_outcome_progress`.
- Γεγονότα (4): `GradeCategoriesDefined`, `GradeRecorded`, `GradeScaleDefined`, `GradesLocked`.
- Παραδοτέα: Κατηγορίες, βάρη, GradeEntry; Κλίμακες ως plugins (20βαθμη, 10βαθμη, A–F, ECTS); OutcomeProgress.
- Αποδοχή: Ο τελικός βαθμός ξαναϋπολογίζεται ίδιος από τα entries.
- Πύλη: tests/gradebook_calc.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### G1-DASH Πίνακες ελέγχου ανά ρόλο

- Φάση 2, πακέτο G1, ροή εργασίας `analytics`, μέγεθος M, κίνδυνος L.
- Προαπαιτεί: `G1-BOOK`, `A1-BOARD`.
- Contexts: C19. ADR: 010. Μοτίβα: Read model.
- Αρχεία: `src/features/analytics/dash`, `src/ui`.
- Λειτουργίες (1): `report.get_dashboard`.
- Παραδοτέα: Μαθητής, καθηγητής, γονέας, διεύθυνση.
- Αποδοχή: Κάθε αριθμός έχει «από πού βγαίνει».
- Πύλη: tests/dashboards.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### UI-2 Οθόνες φάσης 2 (ιδιαίτερος, τάξη, εργασίες, βαθμολόγιο)

- Φάση 2, πακέτο UI, ροή εργασίας `ui`, μέγεθος XL, κίνδυνος M.
- Προαπαιτεί: `T1-TUT`, `A1-BOARD`, `G1-DASH`, `TH1-NOT`, `E1-SHARE`, `X1-GATE`, `LX-CLASS`, `LX-QUAL`.
- Contexts: όλα. ADR: 002, 054. Μοτίβα: Lit components, i18n.
- Αρχεία: `src/ui`, `src/features/*/ui`, `i18n`.
- Παραδοτέα: Οθόνες με τους κανόνες UI του έργου (λιτές, 320px χωρίς οριζόντια κύλιση); Κείμενα σε en, el, ru, de, fr; WCAG 2.2 AA.
- Αποδοχή: Κάθε οθόνη περνά axe και τον έλεγχο 320px.
- Πύλη: tests/a11y.js + tests/i18n.js + e2e φάσης 2
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### PD1-CAT Κατάλογος παιδαγωγικής (εισαγωγή από lil_greekling)

- Φάση 3, πακέτο PD1, ροή εργασίας `pedagogy`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `F0-OPS`.
- Contexts: C17. ADR: 021. Μοτίβα: Anti-corruption layer, Registry.
- Αρχεία: `src/features/pedagogy`, `tools/pedagogy_import`.
- Λειτουργίες (5): `pedagogy.get_axis`, `pedagogy.get_term`, `pedagogy.import_release`, `pedagogy.propose_correction`, `pedagogy.search_terms`.
- Γεγονότα (2): `CorrectionProposed`, `PedagogyCatalogReleased`.
- Παραδοτέα: Άξονες, όροι, πρότυπα, itemDimensions, bindings; ACL από τη μορφή του lil_greekling; Εκδόσεις καταλόγου.
- Αποδοχή: Εισαγωγή του ίδιου release είναι ταυτοδύναμη.
- Πύλη: tests/pedagogy_import.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### PD2-PLAN Σχέδιο μαθήματος με παιδαγωγική και έλεγχοι διαστάσεων

- Φάση 3, πακέτο PD2, ροή εργασίας `pedagogy`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `PD1-CAT`.
- Contexts: C5, C17. ADR: 010. Μοτίβα: Specification, Template method.
- Αρχεία: `src/features/planning/lesson`.
- Λειτουργίες (17): `pedagogy.suggest_from_class_data`, `plan.apply_template`, `plan.archive_lesson_plan`, `plan.check_dimensions`, `plan.check_lesson_plan`, `plan.create_lesson_plan`, `plan.declare_variant`, `plan.define_outcome`, `plan.delete_draft`, `plan.discard_draft`, `plan.duplicate_lesson_plan`, `plan.get_outcome_coverage`, `plan.import_framework`, `plan.map_outcome`, `plan.publish_lesson_plan`, `plan.set_pedagogy`, `plan.unarchive_lesson_plan`.
- Γεγονότα (13): `FrameworkImported`, `LessonPlanArchived`, `LessonPlanCreated`, `LessonPlanDeleted`, `LessonPlanDiscarded`, `LessonPlanDuplicated`, `LessonPlanPublished`, `LessonPlanUnarchived`, `OutcomeDefined`, `OutcomeMapped`, `PedagogySet`, `PedagogyTemplateApplied`, `PedagogyVariantDeclared`.
- Παραδοτέα: LearningOutcome, ταξινομίες στόχων (objective-taxonomy); LessonPlan (φάσεις, χρόνος, στόχοι, παιδαγωγική ανά άξονα); Πρότυπα, πρότυπο «Αυτομελέτη noema», DimensionCheck.
- Αποδοχή: Ένα σχέδιο με όρο που απαιτεί διάσταση χωρίς κάλυψη δείχνει σαφές μήνυμα.
- Πύλη: tests/dimension_check.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### TD0-BASE Επιμόρφωση: πρόβα, σύντομες προσομοιώσεις, πρόοδος

- Φάση 3, πακέτο TD0, ροή εργασίας `teacher-dev`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `PD1-CAT`.
- Contexts: C18. ADR: 010. Μοτίβα: Simulation engine plugin.
- Αρχεία: `src/features/teacher-dev`.
- Λειτουργίες (9): `org.get_features`, `org.set_feature`, `tdev.act`, `tdev.complete_episode`, `tdev.get_rehearsal`, `tdev.get_simulation_view`, `tdev.replay`, `tdev.start_rehearsal`, `tdev.start_simulation`.
- Γεγονότα (6): `RehearsalCompleted`, `RehearsalStarted`, `SimulationActionTaken`, `SimulationCompleted`, `SimulationReplayed`, `SimulationStarted`.
- Παραδοτέα: Rehearsal; Σύντομα σενάρια.
- Αποδοχή: Ένα σενάριο ξαναπαίζεται ντετερμινιστικά με seed.
- Πύλη: tests/simulation_seed.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### PD2-AI Πρόχειρο με AI (review)

- Φάση 3, πακέτο PD2, ροή εργασίας `agents`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `PD2-PLAN`, `L2-AGT`.
- Contexts: C5, C16. ADR: 024. Μοτίβα: Proposal/Decision.
- Αρχεία: `src/features/planning/draft`.
- Λειτουργίες (2): `plan.draft_with_ai`, `plan.get_draft`.
- Γεγονότα (1): `DraftProduced`.
- Παραδοτέα: DraftRequest → πρόχειρο που ελέγχει ο καθηγητής.
- Αποδοχή: Τίποτα από AI δεν φτάνει στον μαθητή χωρίς έγκριση.
- Πύλη: tests/draft_review.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-PED Παιδαγωγική στο runtime με εκπαιδευτικό και προβλέψεις εκπαιδευτικού

- Φάση 3, πακέτο LX, ροή εργασίας `planning`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `PD2-PLAN`, `LX-PED0`.
- Contexts: C17, C5, C16. ADR: 027, 064. Μοτίβα: Policy, Strategy, Abstract Factory.
- Αρχεία: `src/engines/learning/pedagogy`, `src/features/planning`.
- Λειτουργίες (8): `pedagogy.explain_decision`, `pedagogy.get_coverage`, `pedagogy.list_bindings`, `pedagogy.preview_plan`, `pedagogy.publish_policy`, `pedagogy.save_binding`, `plan.list_class_predictions`, `plan.record_class_prediction`.
- Γεγονότα (3): `ClassPredictionRecorded`, `PedagogyBindingSaved`, `PedagogyPolicyPublished`.
- Παραδοτέα: PedagogyBinding και κάλυψη ανά όρο; PedagogyPolicy με 7 επίπεδα προτεραιότητας; Μύθοι απορρίπτονται; Προβλέψεις εκπαιδευτικού.
- Αποδοχή: Ο αυτόματος επιλογέας δεν αλλάζει σιωπηρά επιλογή εκπαιδευτικού· κάθε απόρριψη έχει κωδικό λόγου.
- Πύλη: tests/pedagogy_policy.js + tests/teacher_prediction.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-TDX Από την τάξη στην επιμόρφωση και διαγνωστική ικανότητα

- Φάση 3, πακέτο LX, ροή εργασίας `teacher-dev`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `TD0-BASE`, `LX-CLASS`, `LX-ERR`.
- Contexts: C18. ADR: 026, 028. Μοτίβα: Rules, Rubric, Simulation.
- Αρχεία: `src/features/teacher-dev`.
- Λειτουργίες (3): `tdev.get_diagnostic_profile`, `tdev.get_training_suggestions`, `tdev.submit_diagnosis`.
- Γεγονότα (1): `DiagnosisSubmitted`.
- Παραδοτέα: Ιδιωτικές προτάσεις επιμόρφωσης από μοτίβα; 4 κριτήρια διαγνωστικής ικανότητας, ανασύνθεση λάθους, assessment of assessment; Εικονικοί μαθητές με κρυφή παρανόηση από τη βιβλιοθήκη.
- Αποδοχή: Δύο διαφορετικές καλές δοκιμές παίρνουν πλήρη πίστωση· καμία πρόταση δεν φτάνει σε τρίτο.
- Πύλη: tests/diagnostic_competence.js + tests/training_suggestions.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### UI-3 Οθόνες φάσης 3

- Φάση 3, πακέτο UI, ροή εργασίας `ui`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `PD2-AI`, `TD0-BASE`, `LX-PED`, `LX-TDX`.
- Contexts: όλα. ADR: 002. Μοτίβα: Lit components, i18n.
- Αρχεία: `src/ui`, `i18n`.
- Παραδοτέα: Σχεδιασμός μαθήματος, κατάλογος, επιμόρφωση.
- Αποδοχή: axe + 320px + i18n.
- Πύλη: tests/a11y.js + e2e φάσης 3
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### S1-HIER Ιεραρχία, ρόλοι ανά μονάδα, ημερολόγιο, branding, πόροι

- Φάση 4, πακέτο S1, ροή εργασίας `org`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `I1-AUTHZ`, `O1-ORG`.
- Contexts: C1, C2, C22. ADR: 015, 075, 076. Μοτίβα: Composite, Closure table.
- Αρχεία: `src/features/org`, `src/features/identity`.
- Λειτουργίες (25): `class.add_assistant`, `class.add_coteacher`, `class.list_staff`, `iam.assign_role`, `iam.define_role`, `iam.explain_access`, `iam.revoke_role`, `org.add_resource`, `org.archive_unit`, `org.cancel_reservation`, `org.close_term`, `org.create_unit`, `org.define_calendar`, `org.find_free_resource`, `org.get_calendar`, `org.get_tree`, `org.get_unit`, `org.list_reservations`, `org.list_resources`, `org.move_unit`, `org.open_term`, `org.reserve_resource`, `platform.get_branding`, `platform.set_branding`, `platform.verify_domain`.
- Γεγονότα (16): `AssistantAdded`, `BrandingChanged`, `CalendarDefined`, `CoteacherAdded`, `DomainVerified`, `OrgUnitArchived`, `OrgUnitCreated`, `OrgUnitMoved`, `ReservationCancelled`, `ResourceAdded`, `ResourceReserved`, `RoleAssigned`, `RoleDefined`, `RoleRevoked`, `TermClosed`, `TermOpened`.
- Παραδοτέα: OrgUnit δέντρο; Ρόλοι ανά μονάδα; Ημερολόγιο, εξάμηνα, αργίες; Branding, domain; Αίθουσες, κρατήσεις.
- Αποδοχή: Ρόλος σε μονάδα κληρονομείται στις υπομονάδες και όχι προς τα πάνω.
- Πύλη: tests/org_tree.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### S1-ENR Αιτήσεις, κύκλος ζωής εγγραφής, φάκελος μαθητή

- Φάση 4, πακέτο S1, ροή εργασίας `enrolment`, μέγεθος L, κίνδυνος H.
- Προαπαιτεί: `S1-HIER`, `E1-INV`.
- Contexts: C3. ADR: 010, 077. Μοτίβα: State machine, Field encryption.
- Αρχεία: `src/features/enrolment`.
- Λειτουργίες (17): `enrol.archive`, `enrol.change_section`, `enrol.decide_application`, `enrol.get_history`, `enrol.get_record`, `enrol.graduate`, `enrol.link_guardian`, `enrol.list_applications`, `enrol.list_intakes`, `enrol.promote_from_waitlist`, `enrol.resume`, `enrol.set_intake`, `enrol.submit_application`, `enrol.suspend`, `enrol.transfer`, `enrol.update_record`, `enrol.withdraw`.
- Γεγονότα (12): `ApplicationDecided`, `ApplicationSubmitted`, `EnrolmentArchived`, `EnrolmentChanged`, `EnrolmentSuspended`, `EnrolmentTransferred`, `EnrolmentWithdrawn`, `GuardianLinked`, `IntakeSet`, `StudentGraduated`, `StudentRecordUpdated`, `WaitlistPromoted`.
- Παραδοτέα: Application, Waitlist; Enrolment state machine; StudentRecord, Guardian, Accommodation (κρυπτογραφημένο).
- Αποδοχή: Μη έγκυρη μετάβαση απορρίπτεται με λόγο.
- Πύλη: tests/enrolment_states.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### S1-LIB Βιβλιοθήκη ιδρύματος και πρότυπα μαθημάτων

- Φάση 4, πακέτο S1, ροή εργασίας `planning`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `PD2-PLAN`, `S1-HIER`.
- Contexts: C6, C5. ADR: 010, 078. Μοτίβα: Approval workflow, Prototype.
- Αρχεία: `src/features/library`.
- Λειτουργίες (13): `library.approve`, `library.archive_item`, `library.create_item`, `library.get_item`, `library.list_reviews`, `library.publish`, `library.reject`, `library.save_version`, `library.search`, `library.submit_for_approval`, `library.use_item`, `plan.copy_course_to_term`, `plan.preview_copy`.
- Γεγονότα (9): `CourseCopied`, `LibraryItemApproved`, `LibraryItemArchived`, `LibraryItemCreated`, `LibraryItemPublished`, `LibraryItemRejected`, `LibraryItemSubmitted`, `LibraryItemUsed`, `LibraryVersionSaved`.
- Παραδοτέα: Library, ContentVersion, ApprovalRequest; CourseTemplate, αντιγραφή σε νέο εξάμηνο.
- Αποδοχή: Αντιγραφή μαθήματος δεν μεταφέρει δεδομένα μαθητών.
- Πύλη: tests/course_copy.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### S1-SSO SSO, παιδικοί κωδικοί, εισαγωγή μαθητών

- Φάση 4, πακέτο S1, ροή εργασίας `identity`, μέγεθος L, κίνδυνος H.
- Προαπαιτεί: `S1-HIER`.
- Contexts: C1, C20, C3. ADR: 021, 079. Μοτίβα: Adapter, ACL.
- Αρχεία: `src/features/identity`, `src/features/integrations`.
- Λειτουργίες (16): `iam.child_sign_in`, `iam.child_sign_in_page`, `iam.configure_sso`, `iam.find_sso`, `iam.get_sso_status`, `iam.issue_child_credentials`, `iam.print_login_cards`, `iam.reset_child_credential`, `iam.test_sso`, `integ.apply_roster_import`, `integ.connect_roster_source`, `integ.get_import_report`, `integ.get_sync_status`, `integ.preview_roster_import`, `integ.sync_oneroster`, `integ.sync_roster`.
- Γεγονότα (10): `ChildCredentialReset`, `ChildCredentialsIssued`, `ChildSignedIn`, `OneRosterSynced`, `RosterImported`, `RosterPreviewed`, `RosterSourceConnected`, `RosterSynced`, `SsoConfigured`, `SsoTested`.
- Παραδοτέα: SAML/OIDC, SCIM; Κωδικός εικόνας, κάρτα QR; CSV preview → apply, OneRoster 1.2, Google/MS.
- Αποδοχή: Η εισαγωγή είναι ταυτοδύναμη με ExternalIdMap.
- Πύλη: tests/roster_import.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### D1-SYL Ύλη με ημερομηνίες, προγραμματισμένη δημοσίευση, ωρολόγιο

- Φάση 4, πακέτο D1, ροή εργασίας `planning`, μέγεθος M, κίνδυνος L.
- Προαπαιτεί: `C4-SPACE`, `S1-HIER`.
- Contexts: C5, C6. ADR: 010, 080. Μοτίβα: Scheduler.
- Αρχεία: `src/features/planning`.
- Λειτουργίες (8): `class.export_ics`, `class.get_timetable`, `class.set_timetable`, `plan.attach_roadmap`, `plan.get_release_schedule`, `plan.get_syllabus`, `plan.schedule_release`, `plan.schedule_steps`.
- Γεγονότα (4): `ContentReleaseScheduled`, `PlanRoadmapAttached`, `StepsScheduled`, `TimetableChanged`.
- Παραδοτέα: Roadmap με ημερομηνίες; PublicationSchedule; Timetable, Meeting.
- Αποδοχή: Περιεχόμενο εμφανίζεται ακριβώς στην ώρα του tenant.
- Πύλη: tests/release_schedule.js (ζώνες ώρας, LocalDay)
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### S1-CLS Ομάδες, live, παρουσίες, video

- Φάση 4, πακέτο S1, ροή εργασίας `classroom`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `C4-SPACE`, `S1-HIER`.
- Contexts: C4, C20. ADR: 010, 081. Μοτίβα: State machine, Strategy (αυτόματη ομαδοποίηση).
- Αρχεία: `src/features/classroom`.
- Λειτουργίες (21): `class.attach_video_link`, `class.auto_group`, `class.check_in_qr`, `class.close_question`, `class.create_group`, `class.end_live`, `class.excuse_absence`, `class.get_attendance`, `class.get_check_in_code`, `class.get_join_info`, `class.get_live_board`, `class.join_live`, `class.list_groups`, `class.list_video_links`, `class.open_check_in`, `class.push_question`, `class.record_attendance`, `class.remove_video_link`, `class.start_live`, `class.submit_live_answer`, `class.update_group`.
- Γεγονότα (14): `AbsenceExcused`, `AttendanceRecorded`, `CheckInOpened`, `GroupChanged`, `GroupDissolved`, `GroupFormed`, `LiveAnswerSubmitted`, `LiveDeviceJoined`, `LiveQuestionClosed`, `LiveQuestionPushed`, `LiveSessionEnded`, `LiveSessionStarted`, `VideoLinkAttached`, `VideoLinkRemoved`.
- Παραδοτέα: Group σταθερή/αυτόματη; VideoLink; LiveSession; Attendance, QR check-in, Excuse.
- Αποδοχή: Live με 30 συσκευές κρατά κοινή κατάσταση.
- Πύλη: tests/live_session.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### TH1-COMM Ανακοινώσεις και μηνύματα

- Φάση 4, πακέτο TH1, ροή εργασίας `communication`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `TH1-NOT`, `S1-HIER`.
- Contexts: C11. ADR: 010, 082. Μοτίβα: Observer, Outbox.
- Αρχεία: `src/features/communication`, `src/features/social`.
- Λειτουργίες (12): `comm.announce`, `comm.cancel_announcement`, `comm.get_announcement`, `comm.get_conversation`, `comm.get_messaging_rules`, `comm.list_announcements`, `comm.list_conversations`, `comm.mark_conversation_read`, `comm.schedule_announcement`, `comm.send_message`, `comm.set_guardian_rules`, `comm.set_messaging_rules`.
- Γεγονότα (7): `AnnouncementCancelled`, `AnnouncementPublished`, `AnnouncementScheduled`, `ConversationRead`, `GuardianMessagingRulesSet`, `MessageSent`, `MessagingRulesSet`.
- Παραδοτέα: Announcement με προγραμματισμό; Conversation με κανόνες SOCIAL.md.
- Αποδοχή: Μήνυμα σε ανήλικο ακολουθεί τους κανόνες γονέα και ιδρύματος.
- Πύλη: tests/messaging_rules.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### L4-ICS Ημερολόγιο ICS

- Φάση 4, πακέτο L4, ροή εργασίας `integrations`, μέγεθος S, κίνδυνος L.
- Προαπαιτεί: `D1-SYL`.
- Contexts: C20. ADR: 021, 085. Μοτίβα: Adapter.
- Αρχεία: `src/features/integrations`.
- Λειτουργίες (3): `integ.connect_calendar`, `integ.disconnect_calendar`, `integ.get_feed_url`.
- Γεγονότα (2): `CalendarConnected`, `CalendarDisconnected`.
- Παραδοτέα: ICS feed ανά πρόσωπο.
- Αποδοχή: Το feed περνά validator iCalendar.
- Πύλη: tests/ics_feed.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### S1-ASG Φόρτος ανάμεσα στα μαθήματα και αυθεντικότητα

- Φάση 4, πακέτο S1, ροή εργασίας `assignments`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `A1-ASG`, `S1-CLS`.
- Contexts: C7, C8. ADR: 010, 086. Μοτίβα: Saga, Policy.
- Αρχεία: `src/features/assignments`.
- Λειτουργίες (15): `assign.cancel_oral_check`, `assign.check_workload`, `assign.clear_load_limits`, `assign.get_class_load`, `assign.get_learner_load`, `assign.get_load_limits`, `assign.get_oral_check`, `assign.get_unit_load`, `assign.get_writing_history`, `assign.list_oral_checks`, `assign.record_oral_check`, `assign.request_oral_check`, `assign.schedule_oral_check`, `assign.set_estimate`, `assign.set_load_limits`.
- Γεγονότα (8): `AssignmentEstimateSet`, `AssignmentPublishedOverLimit`, `LoadLimitsCleared`, `LoadLimitsSet`, `OralCheckCancelled`, `OralCheckRecorded`, `OralCheckRequested`, `OralCheckScheduled`.
- Παραδοτέα: WorkloadCalendar με προειδοποίηση; AuthenticityCheck (προφορικός έλεγχος, όχι proctoring).
- Αποδοχή: Φόρτος πάνω από όριο δίνει προειδοποίηση πριν τη δημοσίευση.
- Πύλη: tests/homework_load.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### S1-ASM Εξετάσεις: τράπεζα, blueprint, παραλλαγές, διευκολύνσεις

- Φάση 4, πακέτο S1, ροή εργασίας `assessment`, μέγεθος XL, κίνδυνος H.
- Προαπαιτεί: `S1-ENR`, `A1-ASG`.
- Contexts: C8, C3. ADR: 010, 020, 087. Μοτίβα: Strategy, Seeded generator, Specification.
- Αρχεία: `src/features/assessment`.
- Λειτουργίες (21): `assess.add_items`, `assess.apply_accommodations`, `assess.check_blueprint`, `assess.compare_variants`, `assess.configure_delivery`, `assess.create`, `assess.define_blueprint`, `assess.generate_variants`, `assess.get`, `assess.get_calendar`, `assess.get_effective_accommodations`, `assess.get_oral_sheet`, `assess.get_variant_report`, `assess.list`, `assess.list_items`, `assess.mark_criterion`, `assess.preview_variant`, `assess.schedule`, `assess.share_items`, `assess.start_oral`, `enrol.set_accommodation`.
- Γεγονότα (11): `AccommodationApplied`, `AccommodationChanged`, `AssessmentCreated`, `AssessmentScheduled`, `BlueprintDefined`, `CriterionMarked`, `DeliveryConfigured`, `ItemsAdded`, `ItemsShared`, `OralStarted`, `VariantsGenerated`.
- Παραδοτέα: Assessment, ItemBank, Blueprint; VariantPlan (seed, παραμετρικά, ισόμορφα, multistage); Διευκολύνσεις από το προφίλ με σημαία συγκρισιμότητας; Προφορικές και πρακτικές.
- Αποδοχή: Δύο μαθητές με διαφορετική παραλλαγή παίρνουν ισοδύναμο blueprint.
- Πύλη: tests/exam_blueprint.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### S1-OFF Ώρες γραφείου και δημόσιο προφίλ

- Φάση 4, πακέτο S1, ροή εργασίας `communication`, μέγεθος S, κίνδυνος L.
- Προαπαιτεί: `TH1-COMM`, `T1-TUT`.
- Contexts: C11, C12. ADR: 010, 088. Μοτίβα: Booking.
- Αρχεία: `src/features/communication`, `src/features/tutoring`.
- Λειτουργίες (9): `comm.book_slot`, `comm.cancel_slot`, `comm.find_slots`, `comm.get_office_hours`, `comm.list_bookings`, `comm.publish_office_hours`, `comm.reschedule_slot`, `tutor.get_public_profile`, `tutor.publish_profile`.
- Γεγονότα (5): `OfficeHoursPublished`, `ProfilePublished`, `SlotBooked`, `SlotCancelled`, `SlotRescheduled`.
- Παραδοτέα: OfficeHours, Booking; PublicProfile.
- Αποδοχή: Κράτηση ώρας γραφείου σέβεται το ημερολόγιο.
- Πύλη: tests/office_hours.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-EXAM Διάγνωση μετά την οριστικοποίηση

- Φάση 4, πακέτο LX, ροή εργασίας `assessment`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `S1-ASM`, `LX-DIAG`.
- Contexts: C8, C15. ADR: 026, 090. Μοτίβα: Blueprint, State machine.
- Αρχεία: `src/features/assessment/application/postfinal`, `src/features/assessment/domain/postfinal`.
- Λειτουργίες (4): `assess.approve_diagnosis`, `assess.diagnose`, `assess.get_diagnosis`, `assess.set_diagnosis_map`.
- Γεγονότα (3): `DiagnosisMapSet`, `ExamDiagnosed`, `ExamDiagnosisApproved`.
- Παραδοτέα: Καμία δοκιμή ή βοήθεια πριν την οριστικοποίηση; Αναφορά με ανεξάρτητη και υποστηριζόμενη επίδοση χωριστά.
- Αποδοχή: Η διάγνωση ανοίγει μόνο μετά το ScoreFinalised.
- Πύλη: tests/exam_diagnosis.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### S1-MARK Βαθμολόγηση, τυφλή διόρθωση, ενστάσεις, ανάλυση θεμάτων

- Φάση 4, πακέτο S1, ροή εργασίας `assessment`, μέγεθος L, κίνδυνος H.
- Προαπαιτεί: `S1-ASM`.
- Contexts: C8, C19. ADR: 010, 024, 089. Μοτίβα: Blinding policy, State machine.
- Αρχεία: `src/features/assessment`.
- Λειτουργίες (19): `assess.assign_markers`, `assess.auto_grade`, `assess.compute_item_analysis`, `assess.decide_appeal`, `assess.file_appeal`, `assess.finalise_marks`, `assess.get_appeal_history`, `assess.get_item_analysis`, `assess.get_marking_queue`, `assess.get_results`, `assess.list_appeals`, `assess.list_item_flags`, `assess.mark`, `assess.reconcile_marks`, `assess.record_responses`, `assess.release_results`, `assess.reveal_identities`, `assess.review_appeal`, `assess.review_item_flag`.
- Γεγονότα (13): `AppealFiled`, `AppealResolved`, `AppealUnderReview`, `AutoGradeProduced`, `IdentitiesRevealed`, `ItemAnalysisComputed`, `ItemFlagReviewed`, `MarkersAssigned`, `MarksReconciled`, `ResponseMarked`, `ResponsesRecorded`, `ResultsReleased`, `ScoreFinalised`.
- Παραδοτέα: Τυφλή διόρθωση με κωδικούς, ανακάτεμα ανά θέμα; Αποκάλυψη μετά το κλείδωμα (approve); Appeal, Regrade; p-value, διακριτική, point-biserial.
- Αποδοχή: Ο διορθωτής δεν βλέπει ταυτότητα πριν το κλείδωμα· κάθε πρόωρη αποκάλυψη καταγράφεται.
- Πύλη: tests/marking_appeals.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### S1-GRD Πρώιμη ειδοποίηση, αναφορές προόδου, κανονικοποίηση, portfolio

- Φάση 4, πακέτο S1, ροή εργασίας `gradebook`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `G1-BOOK`, `S1-MARK`, `L2-AGT`.
- Contexts: C9, C16, C19. ADR: 010, 024, 091. Μοτίβα: Strategy (μέθοδοι), Preview, Derived record.
- Αρχεία: `src/features/gradebook`, `src/features/analytics/portfolio`.
- Λειτουργίες (20): `agents.acknowledge_warning`, `agents.list_warnings`, `grade.apply_normalisation`, `grade.create_progress_report`, `grade.draft_report_text`, `grade.get_normalisation`, `grade.get_report`, `grade.get_rules`, `grade.list_reports`, `grade.preview_normalisation`, `grade.publish_report`, `grade.revert_normalisation`, `grade.review_report`, `grade.set_rules`, `grade.update_report`, `report.add_portfolio_piece`, `report.comment_portfolio_piece`, `report.export_portfolio`, `report.get_portfolio`, `report.update_portfolio_piece`.
- Γεγονότα (13): `EarlyWarningReviewed`, `GradeRulesSet`, `NormalisationApplied`, `NormalisationReverted`, `PortfolioCommented`, `PortfolioExportRequested`, `PortfolioPieceAdded`, `PortfolioPieceChanged`, `ProgressReportCreated`, `ProgressReportPublished`, `ProgressReportReviewed`, `ProgressReportUpdated`, `ReportTextDrafted`.
- Παραδοτέα: EarlyWarning ως πρόταση; ProgressReport; NormalisationRun με preview (z/T, percentiles, curve, IRT), ωμοί βαθμοί κρατιούνται; Portfolio.
- Αποδοχή: Η κανονικοποίηση αναιρείται και οι ωμοί βαθμοί δεν αλλάζουν ποτέ.
- Πύλη: tests/grades_reports.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### S1-REP Αναφορές ιδρύματος, φόρτος καθηγητών, αξιολόγηση μαθημάτων, εξαγωγές

- Φάση 4, πακέτο S1, ροή εργασίας `analytics`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `S1-GRD`.
- Contexts: C19, C20. ADR: 010, 095. Μοτίβα: Read model, k-anonymity.
- Αρχεία: `src/features/analytics`, `src/features/integrations/application/exports.ts`, `src/features/integrations/domain/export-formats.ts`.
- Λειτουργίες (17): `integ.export_oneroster_results`, `integ.export_report`, `integ.get_export`, `integ.list_exports`, `report.close_evaluation`, `report.get_evaluation`, `report.get_evaluation_results`, `report.get_institution_report`, `report.get_teacher_workload`, `report.list_evaluation_comments`, `report.list_evaluation_forms`, `report.list_evaluations`, `report.moderate_evaluation_comment`, `report.open_evaluation`, `report.refresh`, `report.save_evaluation_form`, `report.submit_evaluation`.
- Γεγονότα (8): `EvaluationClosed`, `EvaluationCommentModerated`, `EvaluationFormSaved`, `EvaluationOpened`, `EvaluationSubmitted`, `OneRosterExportRequested`, `ReportExportRequested`, `ReportRefreshed`.
- Παραδοτέα: InstitutionReports; TeacherWorkload; Ανώνυμη CourseEvaluation (ελάχιστο πλήθος); CSV, XLSX-ready rows, OneRoster 1.2 results (xAPI: S1-LRS).
- Αποδοχή: Η ανώνυμη αξιολόγηση δεν εμφανίζεται κάτω από 5 απαντήσεις.
- Πύλη: tests/school_reports.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### LX-INST Συγκεντρωτικά μάθησης ιδρύματος

- Φάση 4, πακέτο LX, ροή εργασίας `analytics`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `S1-REP`, `LX-CLASS`.
- Contexts: C19. ADR: 018, 023, 096. Μοτίβα: Read model, k-anonymity.
- Αρχεία: `src/features/analytics/application/programme.ts`, `src/features/analytics/domain/programme.ts`, `src/features/analytics/domain/programme.test.ts`.
- Λειτουργίες (1): `report.get_programme_learning`.
- Γεγονότα (1): `ProgrammeLearningRefreshed`.
- Παραδοτέα: Κάλυψη στόχων, παρανοήσεις προγράμματος, αποτελεσματικότητα πολιτικών.
- Αποδοχή: Καμία κατάταξη εκπαιδευτικών· κελιά κάτω από το ελάχιστο πλήθος κρύβονται.
- Πύλη: tests/school_learning.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### S1-LRS LRS και ευεξία

- Φάση 4, πακέτο S1, ροή εργασίας `integrations`, μέγεθος M, κίνδυνος H.
- Προαπαιτεί: `S1-REP`, `L2-AGT`.
- Contexts: C20, C16, C11. ADR: 021, 024, 097. Μοτίβα: Adapter, Escalation.
- Αρχεία: `src/features/integrations/lrs`, `src/features/agents/wellbeing`.
- Λειτουργίες (14): `agents.get_wellbeing_alert`, `agents.get_wellbeing_rules`, `agents.list_wellbeing_alerts`, `agents.review_wellbeing_alert`, `agents.route_wellbeing_alert`, `agents.scan_wellbeing`, `agents.set_wellbeing_rules`, `integ.configure_lrs`, `integ.export_xapi`, `integ.get_lrs_status`, `integ.list_lrs_statements`, `integ.remove_lrs`, `integ.retry_lrs_statements`, `integ.set_lrs_sending`.
- Γεγονότα (9): `LrsConfigured`, `LrsRemoved`, `LrsSendingSet`, `LrsStatementsRetried`, `WellbeingAlertReviewed`, `WellbeingAlertRouted`, `WellbeingRulesSet`, `WellbeingScanned`, `XapiExportRequested`.
- Παραδοτέα: xAPI 2.0 προς LRS; WellbeingAlert με δρομολόγηση σε άνθρωπο (review).
- Αποδοχή: Η ειδοποίηση ευεξίας δεν φεύγει χωρίς ανθρώπινο έλεγχο.
- Πύλη: tests/lrs_wellbeing.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### UI-4 Οθόνες φάσης 4

- Φάση 4, πακέτο UI, ροή εργασίας `ui`, μέγεθος XL, κίνδυνος M.
- Προαπαιτεί: `S1-REP`, `S1-LRS`, `S1-OFF`, `S1-LIB`, `S1-SSO`, `L4-ICS`, `TH1-COMM`, `LX-INST`, `LX-EXAM`.
- Contexts: όλα. ADR: 002. Μοτίβα: Lit components, i18n.
- Αρχεία: `src/ui`, `i18n`.
- Παραδοτέα: Οθόνες σχολείου.
- Αποδοχή: axe + 320px + i18n.
- Πύλη: tests/a11y.js + e2e φάσης 4
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### U1-LTI LTI 1.3 Advantage

- Φάση 5, πακέτο U1, ροή εργασίας `integrations`, μέγεθος L, κίνδυνος H.
- Προαπαιτεί: `P0-API`, `S1-SSO`.
- Contexts: C20. ADR: 021, 092. Μοτίβα: Adapter, ACL.
- Αρχεία: `src/features/integrations/application/lti`, `src/features/integrations/domain/lti`, `src/adapters/lti`.
- Λειτουργίες (5): `integ.lti_deep_link`, `integ.lti_launch`, `integ.lti_members`, `integ.lti_post_score`, `integ.register_lti_platform`.
- Γεγονότα (4): `LtiDeepLinkCreated`, `LtiLaunched`, `LtiPlatformRegistered`, `ScorePosted`.
- Παραδοτέα: Launch, Deep Linking, AGS, NRPS.
- Αποδοχή: Περνά το 1EdTech certification suite.
- Πύλη: tests/lti_conformance.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### U1-PROG Προγράμματα, ECTS, δηλώσεις, CASE

- Φάση 5, πακέτο U1, ροή εργασίας `enrolment`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `S1-ENR`, `PD2-PLAN`.
- Contexts: C3, C5. ADR: 021, 093, 094. Μοτίβα: Window, Framework mapping.
- Αρχεία: `src/features/enrolment`, `src/features/planning/outcomes`.
- Λειτουργίες (3): `enrol.check_eligibility`, `enrol.drop_section`, `enrol.enrol_in_section`.
- Γεγονότα (2): `EnrolmentActivated`, `EnrolmentDropped`.
- Παραδοτέα: CourseEnrolment, EnrolmentWindow, ECTS; Εισαγωγή πλαισίων CASE 1.1 στα LearningOutcome.
- Αποδοχή: Εγγραφή εκτός παραθύρου απορρίπτεται με λόγο.
- Πύλη: tests/enrol_window.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### U1-GRAD Κανόνες αποφοίτησης, audit, what-if, transcript

- Φάση 5, πακέτο U1, ροή εργασίας `credentials`, μέγεθος L, κίνδυνος H.
- Προαπαιτεί: `U1-PROG`, `S1-GRD`.
- Contexts: C10, C9. ADR: 010, 101, 102. Μοτίβα: Interpreter (δέντρο εκφράσεων), Specification.
- Αρχεία: `src/features/credentials/domain/rules`, `src/features/credentials/application/rules`, `src/adapters/signer`, `src/adapters/pdf`.
- Λειτουργίες (10): `cred.check_progress`, `cred.define_rule`, `cred.get_rule`, `cred.issue_transcript`, `cred.list_scenarios`, `cred.preview_transcript`, `cred.publish_rule_version`, `cred.revoke_transcript`, `cred.save_scenario`, `cred.what_if`.
- Γεγονότα (5): `CredentialRuleDefined`, `RuleVersionPublished`, `TranscriptIssued`, `TranscriptRevoked`, `WhatIfScenarioSaved`.
- Παραδοτέα: GraduationRule ως δέντρο; AuditRun, WhatIf; Transcript.
- Αποδοχή: Το ίδιο δέντρο δίνει ίδιο αποτέλεσμα σε κάθε έκδοση κανόνα.
- Πύλη: tests/graduation_rules.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### C1-CRED Πιστοποιητικά, OB3, VC 2.0, OID4VCI, ανάκληση

- Φάση 5, πακέτο C1, ροή εργασίας `credentials`, μέγεθος L, κίνδυνος H.
- Προαπαιτεί: `U1-GRAD`.
- Contexts: C10. ADR: 021, 104, 105. Μοτίβα: Signer port, Status list.
- Αρχεία: `src/features/credentials/domain/vc`, `src/features/credentials/application/vc`, `src/ports/vc.ts`, `src/adapters/vc`.
- Λειτουργίες (10): `cred.award_micro`, `cred.define_micro`, `cred.get_credential_offer`, `cred.issue_certificate`, `cred.issue_vc`, `cred.list_micro`, `cred.offer_to_wallet`, `cred.public_verify`, `cred.revoke`, `cred.verify_certificate`.
- Γεγονότα (5): `CredentialIssued`, `CredentialOfferedToWallet`, `CredentialRevoked`, `MicroCredentialAwarded`, `MicroCredentialDefined`.
- Παραδοτέα: PDF με QR; OB3, VC 2.0, EDC; Προσφορά σε wallet (OID4VCI 1.0); StatusList ανάκλησης.
- Αποδοχή: Το credential επαληθεύεται από εξωτερικό verifier.
- Πύλη: tests/vc_verify.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### U1-QA Εξαγωγή διασφάλισης ποιότητας

- Φάση 5, πακέτο U1, ροή εργασίας `analytics`, μέγεθος S, κίνδυνος L.
- Προαπαιτεί: `S1-REP`, `U1-GRAD`.
- Contexts: C19. ADR: 010, 106. Μοτίβα: Report.
- Αρχεία: `src/features/analytics/domain/qa`, `src/features/analytics/application/qa`, `src/plugins/qa`.
- Λειτουργίες (4): `report.export_qa_pack`, `report.list_qa_exports`, `report.list_qa_templates`, `report.preview_qa_pack`.
- Γεγονότα (1): `QaPackExportRequested`.
- Παραδοτέα: QualityAssuranceExport.
- Αποδοχή: Η εξαγωγή αναπαράγεται ίδια.
- Πύλη: tests/qa_export.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### UI-5 Οθόνες φάσης 5

- Φάση 5, πακέτο UI, ροή εργασίας `ui`, μέγεθος L, κίνδυνος M.
- Προαπαιτεί: `C1-CRED`, `U1-LTI`, `U1-QA`.
- Contexts: όλα. ADR: 002. Μοτίβα: Lit components, i18n.
- Αρχεία: `src/ui`, `i18n`.
- Παραδοτέα: Οθόνες πανεπιστημίου.
- Αποδοχή: axe + 320px + i18n.
- Πύλη: tests/a11y.js + e2e φάσης 5
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### TD1-SIM Προχωρημένη επιμόρφωση: τάξη, αναστοχασμός, σύμβουλος, κοινότητα

- Φάση 6, πακέτο TD1, ροή εργασίας `teacher-dev`, μέγεθος XL, κίνδυνος M.
- Προαπαιτεί: `TD0-BASE`, `L2-EVAL`, `PD2-AI`.
- Contexts: C18, C10. ADR: 019, 024. Μοτίβα: Simulation, Advisor as proposal.
- Αρχεία: `src/features/teacher-dev`.
- Λειτουργίες (7): `tdev.get_insights`, `tdev.get_progress`, `tdev.get_weekly_suggestion`, `tdev.join_practice_group`, `tdev.record_reflection`, `tdev.request_observation`, `tdev.submit_observation`.
- Γεγονότα (4): `ObservationRequested`, `ObservationSubmitted`, `PracticeGroupJoined`, `ReflectionRecorded`.
- Παραδοτέα: Προσομοίωση τάξης με εικονικούς μαθητές; Reflection, ReflectionInsight, AdvisorSuggestion; TeacherProgress, PeerObservation, PracticeGroup, TeacherBadge.
- Αποδοχή: Ο σύμβουλος προτείνει, δεν βαθμολογεί τον καθηγητή.
- Πύλη: tests/advisor_proposals.js
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### UI-6 Οθόνες φάσης 6

- Φάση 6, πακέτο UI, ροή εργασίας `ui`, μέγεθος M, κίνδυνος L.
- Προαπαιτεί: `TD1-SIM`.
- Contexts: όλα. ADR: 002. Μοτίβα: Lit components, i18n.
- Αρχεία: `src/ui`, `i18n`.
- Παραδοτέα: Οθόνες επιμόρφωσης.
- Αποδοχή: axe + 320px + i18n.
- Πύλη: tests/a11y.js + e2e φάσης 6
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

### X1-CONF Αξιολόγηση συμμόρφωσης και παρακολούθηση μετά τη διάθεση

- Φάση 7, πακέτο X1, ροή εργασίας `compliance`, μέγεθος M, κίνδυνος M.
- Προαπαιτεί: `X1-GATE`, `UI-5`, `UI-6`.
- Contexts: C21. ADR: 024. Μοτίβα: Post-market monitoring.
- Αρχεία: `docs/compliance`, `src/features/compliance`.
- Παραδοτέα: Πλήρης τεχνικός φάκελος; Σχέδιο παρακολούθησης (άρθρα 72–73); Αναφορά σοβαρών περιστατικών.
- Αποδοχή: Ο φάκελος καλύπτει κάθε λειτουργία υψηλού κινδύνου πριν τις 2/12/2027.
- Πύλη: tests/compliance_file.py
- Μετάβαση: Προσθετικό: καμία υπάρχουσα ροή του noema-academy δεν αλλάζει συμπεριφορά.
- Επαναφορά: Feature flag ανά tenant σε off· τα δεδομένα μένουν, η λειτουργία κρύβεται.

## Κάλυψη λειτουργιών

| Κωδικός | Εργασίες |
| --- | --- |
| Α1 | I1-TEN |
| Α2 | S1-HIER |
| Α3 | I1-AUTHZ |
| Α4 | S1-HIER |
| Α5 | I1-TEN |
| Α6 | S1-HIER |
| Α7 | S1-HIER |
| Α8 | S1-HIER |
| Β1 | E1-INV |
| Β2 | S1-SSO |
| Β3 | S1-SSO |
| Β4 | S1-SSO |
| Β5 | I1-CONS |
| Β6 | S1-ENR |
| Β7 | U1-PROG |
| Β8 | S1-ENR |
| Β9 | S1-ENR |
| Β10 | E1-SHARE |
| Γ1 | C4-SPACE |
| Γ2 | S1-CLS |
| Γ3 | S1-HIER |
| Γ4 | D1-SYL |
| Γ5 | S1-CLS |
| Γ6 | S1-CLS |
| Γ7 | S1-CLS |
| Δ1 | D1-SYL |
| Δ2 | PD2-PLAN |
| Δ3 | PD2-PLAN |
| Δ4 | PD2-AI |
| Δ5 | S1-LIB |
| Δ6 | D1-SYL |
| Δ7 | S1-LIB |
| Δ8 | TD0-BASE |
| Ε1 | A1-ASG |
| Ε2 | A1-ASG |
| Ε3 | A1-ASG |
| Ε4 | A1-ASG |
| Ε5 | A1-ASG |
| Ε6 | A1-ASG |
| Ε7 | A1-BOARD |
| Ε8 | S1-ASG |
| Ε9 | S1-ASG |
| ΣΤ1 | S1-ASM |
| ΣΤ2 | S1-ASM |
| ΣΤ3 | S1-ASM |
| ΣΤ4 | S1-ASM |
| ΣΤ5 | S1-MARK |
| ΣΤ6 | S1-MARK |
| ΣΤ7 | S1-MARK |
| ΣΤ8 | S1-ASM |
| ΣΤ9 | S1-GRD |
| Ζ1 | G1-BOOK |
| Ζ2 | G1-BOOK |
| Ζ3 | G1-BOOK |
| Ζ4 | G1-DASH |
| Ζ5 | S1-GRD |
| Ζ6 | S1-GRD |
| Ζ7 | S1-GRD |
| Η1 | U1-GRAD |
| Η2 | U1-GRAD |
| Η3 | U1-GRAD |
| Η4 | C1-CRED |
| Η5 | C1-CRED |
| Η6 | C1-CRED |
| Η7 | C1-CRED |
| Θ1 | TH1-COMM |
| Θ2 | TH1-COMM |
| Θ3 | TH1-NOT |
| Θ4 | S1-OFF |
| Ι1 | T1-TUT |
| Ι2 | T1-TUT |
| Ι3 | T1-TUT |
| Ι4 | T1-TUT |
| Ι5 | S1-OFF |
| Κ1 | S1-REP |
| Κ2 | S1-REP |
| Κ3 | S1-REP |
| Κ4 | U1-QA |
| Κ5 | S1-REP |
| Λ1 | U1-LTI |
| Λ2 | S1-SSO |
| Λ3 | S1-LRS |
| Λ4 | L4-ICS |
| Μ1 | X1-AUD |
| Μ2 | M2-RET |
| Μ3 | I1-CONS |
| Μ4 | LX-UI1, UI-2, UI-3, UI-4, UI-5, UI-6 |
| Μ5 | S1-LRS |
| Τ1 | PD1-CAT |
| Τ2 | TD0-BASE, TD1-SIM |
| Τ3 | PD2-PLAN |
| Τ4 | TD1-SIM |
| Τ5 | TD1-SIM |
| Ξ1 | LX-EVD |
| Ξ2 | LX-ERR |
| Ξ3 | LX-ERR |
| Ξ4 | LX-ERR |
| Ξ5 | LX-DIAG |
| Ξ6 | LX-DIAG |
| Ξ7 | LX-DIAG |
| Ξ8 | LX-REM |
| Ξ9 | LX-DIAG |
| Ξ10 | LX-SESS |
| Ξ11 | LX-SESS |
| Ξ12 | LX-FB |
| Ξ13 | LX-FB |
| Ξ14 | LX-META |
| Ξ15 | LX-META |
| Ξ16 | LX-META |
| Ξ17 | LX-META |
| Ξ18 | LX-WELL |
| Ξ19 | LX-WELL |
| Ξ20 | LX-PROG |
| Ξ21 | LX-PED |
| Ξ22 | LX-CLASS |
| Ξ23 | LX-CLASS |
| Ξ24 | LX-PED |
| Ξ25 | LX-TDX |
| Ξ26 | LX-TDX |
| Ξ27 | LX-QUAL |
| Ξ28 | LX-OUT |
| Ξ29 | LX-INST |
| Ξ30 | LX-EXAM |
| Ξ31 | LX-PROG |
| Ξ32 | LX-MCP |
| Ξ33 | LX-REM |
| Ξ34 | LX-SESS |

## Ανοιχτές αποφάσεις

| # | Ερώτηση | Πρόταση | Μπλοκάρει | Κατάσταση |
| --- | --- | --- | --- | --- |
| Α1 | Πού τρέχει το API | noema-api στο cluster της Hetzner, Netlify για στατικά και edge | P0-API, P0-DEP | decided |
| Α2 | Ουρά μηνυμάτων | pgmq μέσα στο Postgres | F1-DSP | decided |
| Α3 | Μηχανή εξουσιοδότησης | Δική μας authorize() με παραγόμενη RLS· OpenFGA ή Cedar ως adapter αργότερα | I1-AUTHZ | decided |
| Α4 | SDK για τρίτους | TypeScript πρώτα, Python αργότερα από το ίδιο OpenAPI | F0-GEN | decided |
