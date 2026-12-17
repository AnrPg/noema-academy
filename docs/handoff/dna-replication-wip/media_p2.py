"""P2: videos placed where they teach, and map.mediaSearch for every chapter (rule pack.mediaSearch)."""
import json, os, sys
W = sys.argv[1]
TODAY = '2026-12-17'
CHECK = 'Έλεγχος: υπάρχει και ενσωματώνεται (oEmbed), τίτλος, κανάλι, διάρκεια και περιγραφή· δεν παρακολουθήθηκε ολόκληρο εδώ.'
Y = lambda v: f'https://www.youtube.com/watch?v={v}'

# chapter -> (queries, considered [(id, title, channel, kept, why)], kept: [(item id, vid, title, alt, credit, section, caption, after_text)], why)
P = {
 'ch01': (['histidine titration curve pKa', 'amino acid chirality L D explained', 'ιστιδίνη pKa καμπύλη τιτλοδότησης'],
          [('6e88-OU4Wss', 'Detailed explanation of titration curve of histidine', 'B Ferrell', False, 'Διάλεξη 10 λεπτών πάνω σε πίνακα· επαναλαμβάνει την καμπύλη που η ενότητα ήδη δείχνει και κινεί η δική μας κίνηση.'),
           ('lwowv5bobt8', 'Amino Acid Stereochemistry - R & S vs D & L', 'Leah4sci MCAT', False, 'Εστιάζει σε κανόνες ονοματολογίας R/S για εξετάσεις, όχι στο γιατί η ζωή είναι ομοχειρόμορφη.')],
          [], 'Η τιτλοδότηση της ιστιδίνης φαίνεται ήδη στην κίνηση του κεφαλαίου και η χειρομορφία στα σχήματα· τα βίντεο που βρέθηκαν είναι διαλέξεις που επαναλαμβάνουν το κείμενο.'),
 'ch02': (['peptide bond resonance planar phi psi', 'Ramachandran plot explained', 'γωνίες φ ψ πεπτιδική μονάδα'],
          [('JyUMLSsbecI', 'Understanding PHI and PSI Angles, Ramachandran Plots, & Newman Projections', 'Molecular Memory', True, 'Δείχνει με τρισδιάστατα μοντέλα πώς περιστρέφονται οι δεσμοί φ και ψ και γιατί ο ω μένει επίπεδος: χωρική εικόνα που ένα επίπεδο σχήμα δεν δίνει. ' + CHECK),
           ('aO0l1PReGo0', 'How to Interpret Ramachandran Plots', 'Catalyst University', False, 'Καλή εξήγηση του διαγράμματος, αλλά σε πίνακα· η ενότητα το καλύπτει ήδη με εικόνα και ασκήσεις.')],
          [('vid-ch02-phi-psi', 'JyUMLSsbecI', 'Οι γωνίες φ και ψ σε τρισδιάστατο μοντέλο', 'Τρισδιάστατα μοντέλα πεπτιδικού σκελετού όπου περιστρέφονται οι δεσμοί φ και ψ, με προβολές Newman και το διάγραμμα Ramachandran', 'Molecular Memory (YouTube)', 'ch02-s03',
            'Δες πώς στρίβουν οι δύο αρθρώσεις γύρω από κάθε Cα.',
            'Τι να προσέξεις στο βίντεο (στα αγγλικά): ποιοι δύο δεσμοί γυρίζουν και ποιος μένει άκαμπτος, και πώς οι προβολές Newman δείχνουν γιατί κάποιοι συνδυασμοί φ και ψ φέρνουν άτομα να συγκρουστούν. Αυτές οι συγκρούσεις είναι οι κενές περιοχές του διαγράμματος Ramachandran.')],
          'Κρατήθηκε ένα βίντεο με τρισδιάστατα μοντέλα των γωνιών φ και ψ, γιατί η περιστροφή στον χώρο δεν φαίνεται σε επίπεδο σχήμα.'),
 'ch03': (['protein folding funnel energy landscape', 'hydrophobic effect protein folding entropy water', 'χωνί αναδίπλωσης πρωτεΐνης'],
          [('r7_OVyeyHHs', 'Protein Folding Funnel', 'BioPandit', False, 'Επαναλαμβάνει το διάγραμμα του χωνιού που ήδη δείχνουν η εικόνα και η κίνηση του κεφαλαίου.'),
           ('NtnygsANVjw', 'Lecture 04, concept 05: The hydrophobic effect', 'Erik Lindahl', False, 'Σαφής πανεπιστημιακή διάλεξη, αλλά χωρίς εικόνα που να προσθέτει στο κείμενο της ενότητας για το νερό.'),
           ('YANAso8Jxrk', 'Protein Folding', 'Stony Brook University', False, 'Μόλις 14 δευτερόλεπτα χωρίς εξήγηση· η δική μας κίνηση δείχνει το ίδιο με επεξήγηση.')],
          [], 'Το χωνί το κινεί ήδη η κίνηση του κεφαλαίου με επεξήγηση· τα βίντεο που βρέθηκαν είτε το επαναλαμβάνουν είτε είναι διαλέξεις χωρίς νέα εικόνα.'),
 'ch04': (['dissociation constant Kd binding curve explained', 'ligand binding fractional saturation', 'σταθερά διάστασης KD πρόσδεση'],
          [('3UHJ9gnpqB0', 'Kd, the Dissociation Constant: What is it?', 'Catalyst University', False, 'Ορισμός του KD σε πίνακα, ίδιος με το κείμενο· δεν προσθέτει εικόνα ή πείραμα.'),
           ('g1_i_qwfXxM', 'Quick overview of Kd & binding affinity', 'the bumbling biochemist', False, 'Καλή επισκόπηση, αλλά η ενότητα και η προσομοίωση καλύπτουν ήδη την καμπύλη κατάληψης.')],
          [], 'Η καμπύλη κατάληψης και το KD καλύπτονται από την κίνηση, την προσομοίωση και τους υπολογισμούς· τα βίντεο ήταν διαλέξεις με την ίδια ύλη.'),
 'ch05': (['induced fit vs conformational selection', 'conformational selection animation', 'επαγόμενη προσαρμογή επιλογή διαμόρφωσης'],
          [('TJeVOImqBoU', 'Lecture 09, concept 21: Conformational transitions - induced & selected fit', 'Erik Lindahl', True, 'Σύντομη πανεπιστημιακή διάλεξη (KTH) που συγκρίνει ακριβώς τις δύο οριακές περιγραφές με κινούμενα σχήματα. ' + CHECK),
           ('pVoytz_3H_s', 'Enzymes: The Induced Fit Model', 'RicochetScience', False, 'Δείχνει μόνο την επαγόμενη προσαρμογή, χωρίς την επιλογή διαμόρφωσης· θα ενίσχυε τη μονόπλευρη εικόνα που το κεφάλαιο διορθώνει.')],
          [('vid-ch05-if-cs', 'TJeVOImqBoU', 'Επαγόμενη και επιλεγμένη προσαρμογή', 'Διάλεξη με σχήματα που συγκρίνει την επαγόμενη προσαρμογή με την επιλογή διαμόρφωσης για την πρόσδεση προσδέματος', 'Erik Lindahl (YouTube)', 'ch05-s04',
            'Ένας δεύτερος δάσκαλος για τις δύο διαδρομές του τετραγώνου.',
            'Τι να προσέξεις στο βίντεο (στα αγγλικά): σε κάθε περιγραφή, ποιο γεγονός έρχεται πρώτο, η πρόσδεση ή η αλλαγή σχήματος, και ότι το τελικό σύμπλοκο είναι το ίδιο. Σύγκρινέ το με τις δύο κουκκίδες της κίνησης παραπάνω.')],
          'Κρατήθηκε μία σύντομη διάλεξη που συγκρίνει τις δύο περιγραφές, γιατί δίνει δεύτερη εξήγηση της ίδιας διάκρισης από άλλη οπτική.'),
 'ch06': (['enzyme transition state stabilization', 'serine protease mechanism animation', 'καταλυτική τριάδα μηχανισμός'],
          [('OjWUlGPKpnM', 'Serine Protease Mechanism', 'Nicholas Eugene Grossoehme', True, 'Βήμα βήμα ο μηχανισμός ενός ενζύμου που συνδυάζει γενική κατάλυση οξέος–βάσης και ομοιοπολική κατάλυση: δείχνει τις στρατηγικές του κεφαλαίου να δουλεύουν μαζί σε ένα πραγματικό ένζυμο. ' + CHECK),
           ('NEQ9WS8w-2I', 'Enzymes Stabilize Transition State', 'Andrey K', False, 'Διάλεξη σε πίνακα με την ίδια ιδέα που καλύπτουν το κείμενο και η κίνηση του κεφαλαίου.')],
          [('vid-ch06-serine', 'OjWUlGPKpnM', 'Ο μηχανισμός μιας σερινοπρωτεάσης βήμα βήμα', 'Διάλεξη που δείχνει τα βήματα της υδρόλυσης ενός πεπτιδικού δεσμού από σερινοπρωτεάση, με τα βέλη των ηλεκτρονίων σε κάθε στάδιο', 'Nicholas Eugene Grossoehme (YouTube)', 'ch06-s05',
            'Δύο στρατηγικές του κεφαλαίου σε ένα ένζυμο.',
            'Τι να προσέξεις στο βίντεο (στα αγγλικά): πότε ένα κατάλοιπο παίρνει ή δίνει πρωτόνιο (γενική κατάλυση οξέος–βάσης) και πότε το ένζυμο σχηματίζει προσωρινό ομοιοπολικό δεσμό με το υπόστρωμα (ομοιοπολική κατάλυση). Ρώτα σε κάθε βήμα ποια μεταβατική κατάσταση σταθεροποιείται.')],
          'Κρατήθηκε ένας μηχανισμός βήμα βήμα, γιατί δείχνει τις καταλυτικές στρατηγικές του κεφαλαίου να συνεργάζονται σε ένα πραγματικό ένζυμο.'),
 'ch07': (['Michaelis Menten kinetics derivation', 'kcat/Km catalytic efficiency explained', 'κινητική Michaelis Menten'],
          [('7u2MkbsE_dw', 'Steady states and the Michaelis Menten equation', 'Khan Academy', False, 'Σωστή παραγωγή της εξίσωσης, αλλά το κεφάλαιο την κάνει ήδη βήμα βήμα με τα ίδια σύμβολα.'),
           ('EUunw7voY-o', 'Catalytic Efficiency of Enzymes (kcat/Km)', 'Andrey K', False, 'Διάλεξη σε πίνακα· η ενότητα για το kcat/Km και η άσκηση A έναντι B καλύπτουν το ίδιο.')],
          [], 'Η κινητική είναι μαθηματική και την καλύπτουν η κίνηση της καμπύλης, οι υπολογισμοί και οι ασκήσεις· τα βίντεο επαναλάμβαναν την παραγωγή.'),
 'ch08': (['allostery cooperativity hemoglobin MWC model', 'Hill coefficient explained', 'συνεργατικότητα αιμοσφαιρίνη'],
          [('5xp9lI_fXDo', 'Cooperativity', 'Khan Academy', False, 'Εισαγωγική εξήγηση με την αιμοσφαιρίνη· το κεφάλαιο πάει πιο βαθιά (σύνολα, ανακατανομή).'),
           ('0a3XioISxSE', 'Biochemistry | Hill Coefficients', 'Catalyst University', False, 'Υπολογισμοί του nH σε πίνακα, ίδιοι με την ενότητα της εξίσωσης Hill.')],
          [], 'Η σιγμοειδής απόκριση φαίνεται στην κίνηση και την προσομοίωση του κεφαλαίου· τα βίντεο ήταν εισαγωγικά ή επαναλάμβαναν τους υπολογισμούς.'),
 'ch09': (['kinesin walking animation', 'processivity sliding clamp PCNA animation', 'κινεσίνη κινητήρας ATP'],
          [('YAva4g3Pk6k', 'Kinesin Walking Narrated Version for Garland', 'Graham Johnson', True, 'Επιστημονική κίνηση (για τον εκδότη Garland) με αφήγηση: η κινεσίνη βαδίζει σε μικροσωληνίσκο, με το ATP σε κάθε βήμα. Δείχνει τον μηχανοχημικό κύκλο σε πραγματικό κινητήρα. ' + CHECK),
           ('y-uuk4Pr2i8', 'Kinesin protein walking on microtubule', 'em2134x', False, 'Μόνο 22 δευτερόλεπτα χωρίς αφήγηση και χωρίς πηγή.'),
           ('culys7I8eZg', 'DNA Clamp Loader | Sliding Clamp', 'BMH learning', False, 'Ο δακτύλιος θα διδαχτεί αναλυτικά σε επόμενα βήματα του Roadmap· εδώ αρκεί η ιδέα της επεξεργαστικότητας.')],
          [('vid-ch09-kinesin', 'YAva4g3Pk6k', 'Η κινεσίνη βαδίζει', 'Κίνηση με αφήγηση όπου η κινεσίνη κάνει διαδοχικά βήματα πάνω σε μικροσωληνίσκο, με πρόσδεση και υδρόλυση ATP σε κάθε βήμα', 'Graham Johnson (YouTube)', 'ch09-s07',
            'Ο μηχανοχημικός κύκλος σε έναν πραγματικό κινητήρα.',
            'Τι να προσέξεις στο βίντεο (στα αγγλικά): σε ποια στιγμή του κύκλου κάθε «κεφάλι» είναι σφιχτά δεμένο και πότε χαλαρό, και ότι ένα κεφάλι μένει πάντα δεμένο. Αυτό εξηγεί την υψηλή επεξεργαστικότητα: ο κινητήρας κάνει πολλά βήματα πριν πέσει.')],
          'Κρατήθηκε μία επιστημονική κίνηση της κινεσίνης, γιατί δείχνει τον κύκλο ATP να γίνεται βήματα σε πραγματικό μόριο, κάτι που το κείμενο μόνο περιγράφει.'),
 'ch10': (['kinetic proofreading Hopfield explained', 'ribosome decoding EF-Tu proofreading animation', 'κινητική διόρθωση'],
          [('6O0qD6KCOVE', 'DNA Replication with a Proofreading Polymerase', 'New England Biolabs', True, 'Σύντομη κίνηση από τον κατασκευαστή ενζύμων: μια πολυμεράση αναγνωρίζει ένα λάθος ζεύγος και το αφαιρεί πριν συνεχίσει. ' + CHECK),
           ('xI_4D8603ZQ', 'Systems biology course 2014 Uri Alon - lecture 11: Proofreading', 'Uri Alon', False, 'Εξαιρετική αλλά 78 λεπτών διάλεξη· μεγαλύτερη από όσο χρειάζεται η ιδέα.'),
           ('TfYf_rPWUdY', 'mRNA Translation (Advanced)', 'DNA Learning Center', False, 'Δείχνει τη μετάφραση γενικά, όχι τη διάκριση σωστού και λάθος tRNA.')],
          [('vid-ch10-proofreading', '6O0qD6KCOVE', 'Μια πολυμεράση διορθώνει ένα λάθος', 'Κίνηση όπου μια πολυμεράση DNA συναντά λάθος ζευγάρωμα, μεταφέρει το άκρο στο κέντρο αφαίρεσης, αφαιρεί το λάθος νουκλεοτίδιο και συνεχίζει', 'New England Biolabs (YouTube)', 'ch10-s06',
            'Ένα επιπλέον βήμα ελέγχου, σε κίνηση.',
            'Τι να προσέξεις στο βίντεο (στα αγγλικά): το λάθος ζεύγος κάνει την πολυμεράση να σταματήσει, και το άκρο μετακινείται σε δεύτερο ενεργό κέντρο που αφαιρεί το νουκλεοτίδιο. Ρώτα: είναι αυτός ένας ανεξάρτητος έλεγχος με την έννοια της ενότητας, και τι «πληρώνεται» για αυτόν;')],
          'Κρατήθηκε μία σύντομη κίνηση της διόρθωσης από πολυμεράση, γιατί δείχνει σε πραγματικό ένζυμο ένα δεύτερο στάδιο ελέγχου.'),
 'ch11': (['A B Z DNA forms major minor groove', 'Z-DNA left handed explained', 'μεγάλη μικρή αύλακα DNA'],
          [('aJtJXmINzCE', 'Groovy DNA', 'Albert Courey', True, 'Πανεπιστημιακή διάλεξη (UCLA) με μοριακά μοντέλα για το τι εκτίθεται σε κάθε αύλακα του B-DNA και πώς το διαβάζουν οι πρωτεΐνες. ' + CHECK),
           ('bWaXJfyXfCQ', 'Structural Forms Of DNA', 'Easy Peasy', False, 'Πίνακας διαφορών A, B, Z ίδιος με αυτόν της ενότητας.'),
           ('WCtEWM4W_s4', 'Z DNA', 'Shomu\'s Biology', False, 'Μακροσκελής διάλεξη χωρίς νέα εικόνα.')],
          [('vid-ch11-grooves', 'aJtJXmINzCE', 'Τι διαβάζεται σε κάθε αύλακα', 'Διάλεξη με μοριακά μοντέλα του B-DNA που δείχνει τη μεγάλη και τη μικρή αύλακα και τις ομάδες των βάσεων που εκτίθενται σε καθεμία', 'Albert Courey (YouTube)', 'ch11-s03',
            'Η μεγάλη και η μικρή αύλακα σε μοριακό μοντέλο.',
            'Τι να προσέξεις στο βίντεο (στα αγγλικά): γιατί οι δύο αύλακες έχουν διαφορετικό πλάτος, και ποιοι δότες και δέκτες δεσμών H φαίνονται σε κάθε ζεύγος βάσεων μέσα από τη μεγάλη αύλακα. Αυτό είναι το «αλφάβητο» που διαβάζουν οι πρωτεΐνες χωρίς να ανοίξουν την έλικα.')],
          'Κρατήθηκε μία διάλεξη με μοριακά μοντέλα των αυλάκων, γιατί η τρισδιάστατη θέση των ομάδων δεν φαίνεται καλά σε επίπεδο σχήμα.'),
 'ch12': (['DNA supercoiling linking number twist writhe', 'topoisomerase animation', 'υπερέλιξη DNA τοποϊσομεράση'],
          [('HyP0cEbqKTc', 'DNA Topology', 'MIT Biology Teaching and Learning Group', True, 'Κίνηση από το MIT (μάθημα 7.28x) για τον αριθμό σύνδεσης, τη συστροφή και την υπερέλιξη, σε επίπεδο πανεπιστημίου. ' + CHECK),
           ('wQ5oPL0PqYE', 'Untangler of Knots: The Amazing Topoisomerase Molecular Machine', 'Discovery Science', False, 'Καλή κίνηση της τοποϊσομεράσης II, αλλά το βίντεο του MIT καλύπτει και την τοπολογία που χρειάζεται το κεφάλαιο.'),
           ('EYGrElVyHnU', 'Topoisomerase 1 and 2', 'Ryan b', False, 'Ανεβασμένο αντίγραφο χωρίς σαφή πηγή ή άδεια.')],
          [('vid-ch12-topology', 'HyP0cEbqKTc', 'Τοπολογία DNA (MIT)', 'Κίνηση που δείχνει πώς ο αριθμός σύνδεσης μοιράζεται σε συστροφή και υπερέλιξη και πώς δρουν οι τοποϊσομεράσες', 'MIT Biology Teaching and Learning Group (YouTube)', 'ch12-s03',
            'Lk, Tw και Wr σε κίνηση.',
            'Τι να προσέξεις στο βίντεο (στα αγγλικά): ένα κλειστό μόριο κρατά τον ίδιο αριθμό σύνδεσης όσο κανένας κλώνος δεν κόβεται, και η αλλαγή σε συστροφή μετατρέπεται σε υπερέλιξη. Σύγκρινέ το με τους λογαριασμούς ΔLk = ΔTw + ΔWr της ενότητας.')],
          'Κρατήθηκε η κίνηση του MIT για την τοπολογία, γιατί η τρισδιάστατη υπερέλιξη είναι δύσκολο να φανταστείς από εξισώσεις και επίπεδα σχήματα.'),
 'ch13': (['nucleosome structure animation', 'histone modification inheritance replication', 'νουκλεόσωμα χρωματίνη'],
          [('gbSIBhFwQ4s', 'How DNA is Packaged (Advanced)', 'DNA Learning Center', True, 'Κίνηση (Cold Spring Harbor DNA Learning Center) του τυλίγματος του DNA γύρω από ιστόνες σε νουκλεοσώματα και ανώτερη συσκευασία, με πραγματικές αναλογίες. ' + CHECK),
           ('HB4IAiYqdzA', 'Epigenetic Replication during DNA Replication', 'theCrux', False, '18 λεπτά για θέμα που επανέρχεται αναλυτικά σε επόμενο βήμα του Roadmap.'),
           ('MD3Fc0XOjWk', 'Epigenetics', 'Amoeba Sisters', False, 'Πολύ εισαγωγικό για το επίπεδο του κεφαλαίου.')],
          [('vid-ch13-packaging', 'gbSIBhFwQ4s', 'Πώς πακετάρεται το DNA', 'Κίνηση όπου το DNA τυλίγεται γύρω από οκταμερή ιστονών σε νουκλεοσώματα, που μετά οργανώνονται σε πιο πυκνές δομές', 'DNA Learning Center (YouTube)', 'ch13-s01',
            'Από τη διπλή έλικα στο νουκλεόσωμα.',
            'Τι να προσέξεις στο βίντεο (στα αγγλικά): πόσες φορές περίπου τυλίγεται το DNA γύρω από κάθε οκταμερές και ότι ανάμεσα σε δύο νουκλεοσώματα μένει ένα ελεύθερο κομμάτι DNA. Μετά σκέψου: ποια επιφάνεια του DNA ακουμπά τις ιστόνες και γιατί αυτό δεν εξαρτάται από την αλληλουχία;')],
          'Κρατήθηκε μία κίνηση της συσκευασίας, γιατί η τρισδιάστατη περιέλιξη γύρω από τις ιστόνες και η κλίμακα των νουκλεοσωμάτων δεν φαίνονται σε στατική εικόνα.'),
 'ch14': (['DNA replication fork animation', 'replisome animation', 'διχάλα αντιγραφής κίνηση'],
          [('QjhzJj_AoOk', 'Motors, Switches, and Contacts in the Replisome: Supplemental Video 2', 'Annual Reviews Extra', True, 'Συμπληρωματικό βίντεο της ανασκόπησης Hamdan & Richardson (Annual Review of Biochemistry, 2009): δείχνει το αντιγραφικό σύμπλοκο ως σύνολο κινητήρων και διακοπτών, ακριβώς τη σύνθεση του κεφαλαίου. ' + CHECK),
           ('TNKWgcFPHqw', 'DNA replication - 3D', 'yourgenome', True, 'Γνωστή κίνηση (Wellcome Genome Campus) της διχάλας αντιγραφής· δίνει την εικόνα που θα κουβαλήσεις στο μάθημα της αντιγραφής. ' + CHECK),
           ('Qqe4thU-os8', 'DNA Replication (Updated)', 'Amoeba Sisters', False, 'Πολύ εισαγωγικό για προχωρημένο επίπεδο.')],
          [('vid-ch14-replisome', 'QjhzJj_AoOk', 'Κινητήρες, διακόπτες και επαφές στο αντιγραφικό σύμπλοκο', 'Σύντομη κίνηση από επιστημονική ανασκόπηση που δείχνει τα μέρη του αντιγραφικού συμπλόκου να κινούνται και να αλλάζουν κατάσταση', 'Annual Reviews (YouTube)', 'ch14-s01',
            'Οι τέσσερις ιδέες σε μια πραγματική μηχανή.',
            'Τι να προσέξεις στο βίντεο: ποια μέρη καταναλώνουν νουκλεοτίδια και κινούνται, ποια αλλάζουν κατάσταση σαν διακόπτες, και ποια κρατούν το σύμπλοκο στο DNA. Αντιστοίχισε καθένα με μία από τις τέσσερις ιδέες.'),
           ('vid-ch14-fork3d', 'TNKWgcFPHqw', 'Η αντιγραφή του DNA σε τρισδιάστατη κίνηση', 'Τρισδιάστατη κίνηση της διχάλας αντιγραφής: το DNA ανοίγει και οι δύο κλώνοι αντιγράφονται από ένζυμα που κινούνται μαζί', 'yourgenome (YouTube)', 'ch14-s01',
            'Η διχάλα αντιγραφής, όπως θα τη μελετήσεις στο επόμενο μάθημα.',
            'Τι να προσέξεις στο βίντεο (στα αγγλικά): πού γίνεται η διάνοιξη της έλικας, ότι οι δύο νέοι κλώνοι φτιάχνονται με διαφορετικό τρόπο, και ότι όλα κινούνται μαζί ως μία μηχανή. Κράτησε τις απορίες σου για τα επόμενα βήματα του Roadmap.')],
          'Κρατήθηκαν δύο κινήσεις της αντιγραφής, μία από επιστημονική ανασκόπηση και μία γενική, γιατί το κεφάλαιο προετοιμάζει για το μάθημα της αντιγραφής και η μηχανή σε κίνηση δεν περιγράφεται με λόγια.'),
}

mm_p = os.path.join(W, 'media', 'multimedia.json')
reg = json.load(open(mm_p, encoding='utf-8'))
byid = {it['id']: it for it in reg['items']}
for ch, (queries, considered, kept, why) in P.items():
    used = []
    cp = os.path.join(W, 'chapters', ch + '.json'); c = json.load(open(cp, encoding='utf-8'))
    for iid, vid, title, alt, credit, sid, caption, after in kept:
        byid[iid] = {'id': iid, 'kind': 'youtube', 'url': Y(vid), 'title': title, 'alt': alt, 'credit': credit,
                     'license': 'YouTube Standard License', 'origin': 'web', 'retrieved': TODAY, 'display': 'frame', 'caption': caption}
        used.append(iid)
        s = [x for x in c['sections'] if x['id'] == sid][0]
        if not any(b.get('t') == 'media' and b.get('media') == iid for b in s['blocks']):
            s['blocks'] += [{'t': 'media', 'media': iid, 'display': 'frame', 'caption': caption}, {'t': 'p', 'text': after}]
    json.dump(c, open(cp, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    mp = os.path.join(W, 'map', ch + '.json'); m = json.load(open(mp, encoding='utf-8'))
    m['mediaSearch'] = {'queries': queries, 'verdict': 'used' if used else 'none', 'why': why, 'used': used,
                        'considered': [{'url': Y(v), 'title': f'{t} · {chn}', 'kept': k, 'why': w} for v, t, chn, k, w in considered]}
    json.dump(m, open(mp, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
reg['items'] = sorted(byid.values(), key=lambda it: it['id'])
json.dump(reg, open(mm_p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ok', sum(1 for it in reg['items'] if it['kind'] == 'youtube'), 'videos')
