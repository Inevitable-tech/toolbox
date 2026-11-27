CREATE TABLE monthly_traffic (
 domain text NOT NULL,
 cycle date NOT NULL,
 first_attempt timestamptz,
 due timestamptz NOT NULL DEFAULT now(),
 run_id text,
 report jsonb,
 PRIMARY KEY (domain, cycle)
);
