ALTER TABLE sales
  ADD COLUMN data_source TEXT NOT NULL DEFAULT 'business'
    CHECK (data_source IN ('business', 'synthetic_demo')),
  ADD COLUMN source_reference TEXT,
  ADD CONSTRAINT sales_synthetic_source_reference_check
    CHECK (
      data_source <> 'synthetic_demo'
      OR NULLIF(BTRIM(source_reference), '') IS NOT NULL
    );

CREATE INDEX sales_business_source_date_idx
  ON sales (business_id, data_source, sale_date);

CREATE TABLE business_daily_sales_coverage (
  business_id BIGINT NOT NULL,
  coverage_date DATE NOT NULL,
  coverage_status TEXT NOT NULL
    CHECK (coverage_status IN ('complete', 'incomplete')),
  data_source TEXT NOT NULL
    CHECK (data_source IN ('business', 'synthetic_demo')),
  source_reference TEXT NOT NULL
    CHECK (BTRIM(source_reference) <> ''),
  verified_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  verified_by BIGINT,
  PRIMARY KEY (business_id, coverage_date),
  CONSTRAINT business_daily_sales_coverage_business_fk
    FOREIGN KEY (business_id) REFERENCES businesses (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT business_daily_sales_coverage_verifier_fk
    FOREIGN KEY (verified_by) REFERENCES app_users (id)
    ON UPDATE RESTRICT ON DELETE SET NULL
);

COMMENT ON TABLE business_daily_sales_coverage IS
  'Business-scoped evidence that all sales for a calendar day are reconciled; only complete rows authorize zero-demand inference.';
COMMENT ON COLUMN sales.data_source IS
  'Separates normal business transactions from explicitly labelled synthetic demonstration transactions.';
COMMENT ON COLUMN sales.source_reference IS
  'Dataset/import reference for provenance; required for synthetic demonstration sales.';
