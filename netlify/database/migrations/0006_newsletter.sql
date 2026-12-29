CREATE TABLE newsletter_subscribers (
  email text PRIMARY KEY CHECK (char_length(email) BETWEEN 1 AND 254 AND email = lower(email)),
  subscribed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX newsletter_subscribers_date_idx ON newsletter_subscribers (subscribed_at DESC, email);
