CREATE TABLE wallet_profiles (
  wallet_id uuid PRIMARY KEY REFERENCES wallets(id),
  email text NOT NULL CHECK (length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  email_verified_at timestamptz,
  marketing_opt_in boolean NOT NULL DEFAULT false,
  consent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (NOT marketing_opt_in OR consent_at IS NOT NULL)
);
CREATE INDEX wallet_profiles_email_idx ON wallet_profiles(email);
CREATE TABLE referrals (
  id uuid PRIMARY KEY,
  referrer_wallet_id uuid NOT NULL REFERENCES wallets(id),
  referred_wallet_id uuid NOT NULL UNIQUE REFERENCES wallets(id),
  tag text NOT NULL REFERENCES wallet_tags(alias),
  registered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  seen_at timestamptz,
  deposit_confirmed_at timestamptz,
  deposit_reference text UNIQUE,
  reward_paid_at timestamptz,
  reward_reference text UNIQUE,
  CHECK (referrer_wallet_id <> referred_wallet_id),
  CHECK ((deposit_confirmed_at IS NULL) = (deposit_reference IS NULL)),
  CHECK ((reward_paid_at IS NULL) = (reward_reference IS NULL)),
  CHECK (reward_paid_at IS NULL OR deposit_confirmed_at IS NOT NULL)
);
CREATE INDEX referrals_referrer_idx ON referrals(referrer_wallet_id,registered_at DESC,id DESC);
CREATE TABLE referral_contacts (
  id uuid PRIMARY KEY,
  wallet_id uuid NOT NULL REFERENCES wallets(id),
  name text NOT NULL CHECK (length(name) <= 120),
  emails text[] NOT NULL CHECK (cardinality(emails) <= 10),
  phones text[] NOT NULL CHECK (cardinality(phones) <= 10),
  identity_key text NOT NULL,
  source text NOT NULL CHECK (source IN ('device','manual')),
  storage_consent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (cardinality(emails) + cardinality(phones) > 0),
  UNIQUE (wallet_id,identity_key)
);
CREATE INDEX referral_contacts_wallet_idx ON referral_contacts(wallet_id,created_at DESC,id DESC);
