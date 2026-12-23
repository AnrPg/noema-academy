CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, city TEXT);
CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers(id), total REAL NOT NULL, placed TEXT NOT NULL);
INSERT INTO customers VALUES (1, 'Ada', 'Athens'), (2, 'Boris', 'Thessaloniki'), (3, 'Chloé', 'Athens'), (4, 'Dmitri', NULL), (5, 'Eli', 'Patras');
INSERT INTO orders VALUES (1, 1, 120.0, '2026-01-04'), (2, 1, 80.0, '2026-02-11'), (3, 2, 300.0, '2026-02-12'),
  (4, 3, 45.5, '2026-03-01'), (5, 3, 60.0, '2026-03-02'), (6, 1, 15.0, '2026-03-09'), (7, 5, 105.5, '2026-03-10');
