CREATE TABLE services (
    entry uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    name text NOT NULL,
    category text NOT NULL,
    body text NOT NULL,
    image text NOT NULL,
    billing text NOT NULL CHECK (billing IN ('unknown','free','monthly','annual','usage','once')),
    amount_cents bigint CHECK (amount_cents BETWEEN 0 AND 999999999999),
    currency text NOT NULL,
    basis text NOT NULL,
    UNIQUE (owner_id, name)
);
