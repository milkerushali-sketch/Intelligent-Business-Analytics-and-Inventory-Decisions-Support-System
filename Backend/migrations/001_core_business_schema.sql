CREATE TABLE businesses (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL CHECK (BTRIM(name) <> ''),
  legal_name TEXT,
  contact_email TEXT,
  phone TEXT,
  currency_code CHAR(3) NOT NULL DEFAULT 'USD'
    CHECK (currency_code ~ '^[A-Z]{3}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE categories (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id BIGINT NOT NULL,
  name TEXT NOT NULL CHECK (BTRIM(name) <> ''),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (business_id, id),
  UNIQUE (business_id, name),
  CONSTRAINT categories_business_fk
    FOREIGN KEY (business_id) REFERENCES businesses (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE suppliers (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id BIGINT NOT NULL,
  name TEXT NOT NULL CHECK (BTRIM(name) <> ''),
  contact_name TEXT,
  email TEXT,
  phone TEXT,
  address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (business_id, id),
  UNIQUE (business_id, name),
  UNIQUE (business_id, email),
  CONSTRAINT suppliers_business_fk
    FOREIGN KEY (business_id) REFERENCES businesses (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE products (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id BIGINT NOT NULL,
  category_id BIGINT NOT NULL,
  supplier_id BIGINT,
  sku TEXT NOT NULL CHECK (BTRIM(sku) <> ''),
  name TEXT NOT NULL CHECK (BTRIM(name) <> ''),
  purchase_price NUMERIC(14, 2) NOT NULL CHECK (purchase_price >= 0),
  selling_price NUMERIC(14, 2) NOT NULL CHECK (selling_price >= 0),
  stock_quantity NUMERIC(14, 3) NOT NULL DEFAULT 0
    CHECK (stock_quantity >= 0),
  reorder_level NUMERIC(14, 3) NOT NULL DEFAULT 0
    CHECK (reorder_level >= 0),
  unit_of_measure TEXT NOT NULL DEFAULT 'each'
    CHECK (BTRIM(unit_of_measure) <> ''),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (business_id, id),
  UNIQUE (business_id, sku),
  CONSTRAINT products_business_fk
    FOREIGN KEY (business_id) REFERENCES businesses (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT products_category_business_fk
    FOREIGN KEY (business_id, category_id)
    REFERENCES categories (business_id, id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT products_supplier_business_fk
    FOREIGN KEY (business_id, supplier_id)
    REFERENCES suppliers (business_id, id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE stock_movements (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL,
  movement_type TEXT NOT NULL
    CHECK (movement_type IN ('IN', 'OUT')),
  quantity NUMERIC(14, 3) NOT NULL CHECK (quantity > 0),
  movement_date TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reason TEXT,
  reference TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT stock_movements_reason_or_reference_check
    CHECK (
      NULLIF(BTRIM(reason), '') IS NOT NULL
      OR NULLIF(BTRIM(reference), '') IS NOT NULL
    ),
  CONSTRAINT stock_movements_product_business_fk
    FOREIGN KEY (business_id, product_id)
    REFERENCES products (business_id, id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE sales (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id BIGINT NOT NULL,
  sale_reference TEXT NOT NULL CHECK (BTRIM(sale_reference) <> ''),
  sale_date TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'cancelled', 'refunded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (business_id, id),
  UNIQUE (business_id, sale_reference),
  CONSTRAINT sales_business_fk
    FOREIGN KEY (business_id) REFERENCES businesses (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE sale_items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id BIGINT NOT NULL,
  sale_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL,
  quantity NUMERIC(14, 3) NOT NULL CHECK (quantity > 0),
  unit_selling_price NUMERIC(14, 2) NOT NULL
    CHECK (unit_selling_price >= 0),
  line_total NUMERIC(16, 2)
    GENERATED ALWAYS AS (ROUND(quantity * unit_selling_price, 2)) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT sale_items_sale_business_fk
    FOREIGN KEY (business_id, sale_id)
    REFERENCES sales (business_id, id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT sale_items_product_business_fk
    FOREIGN KEY (business_id, product_id)
    REFERENCES products (business_id, id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX products_business_category_idx
  ON products (business_id, category_id);
CREATE INDEX products_business_supplier_idx
  ON products (business_id, supplier_id)
  WHERE supplier_id IS NOT NULL;
CREATE INDEX products_low_stock_idx
  ON products (business_id, stock_quantity)
  WHERE stock_quantity <= reorder_level;
CREATE INDEX stock_movements_product_date_idx
  ON stock_movements (business_id, product_id, movement_date DESC);
CREATE INDEX stock_movements_business_date_idx
  ON stock_movements (business_id, movement_date DESC);
CREATE INDEX sales_business_date_idx
  ON sales (business_id, sale_date DESC);
CREATE INDEX sales_business_status_date_idx
  ON sales (business_id, status, sale_date DESC);
CREATE INDEX sale_items_product_idx
  ON sale_items (business_id, product_id);
CREATE INDEX sale_items_sale_idx
  ON sale_items (business_id, sale_id);

CREATE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER businesses_set_updated_at
  BEFORE UPDATE ON businesses
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER categories_set_updated_at
  BEFORE UPDATE ON categories
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER suppliers_set_updated_at
  BEFORE UPDATE ON suppliers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER products_set_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER sales_set_updated_at
  BEFORE UPDATE ON sales
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER sale_items_set_updated_at
  BEFORE UPDATE ON sale_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE FUNCTION apply_stock_movement()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE products
  SET stock_quantity = CASE
    WHEN NEW.movement_type = 'IN' THEN stock_quantity + NEW.quantity
    ELSE stock_quantity - NEW.quantity
  END
  WHERE business_id = NEW.business_id
    AND id = NEW.product_id
    AND (
      NEW.movement_type = 'IN'
      OR stock_quantity >= NEW.quantity
    );

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Insufficient stock for stock-out movement'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER stock_movements_apply_quantity
  AFTER INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION apply_stock_movement();

CREATE FUNCTION prevent_stock_movement_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Stock movements are immutable; record a compensating movement'
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER stock_movements_are_immutable
  BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION prevent_stock_movement_mutation();

CREATE FUNCTION refresh_sale_total()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE sales
    SET total_amount = COALESCE(
      (
        SELECT SUM(line_total)
        FROM sale_items
        WHERE business_id = OLD.business_id
          AND sale_id = OLD.sale_id
      ),
      0
    )
    WHERE business_id = OLD.business_id
      AND id = OLD.sale_id;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    UPDATE sales
    SET total_amount = COALESCE(
      (
        SELECT SUM(line_total)
        FROM sale_items
        WHERE business_id = NEW.business_id
          AND sale_id = NEW.sale_id
      ),
      0
    )
    WHERE business_id = NEW.business_id
      AND id = NEW.sale_id;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER sale_items_refresh_sale_total
  AFTER INSERT OR UPDATE OR DELETE ON sale_items
  FOR EACH ROW EXECUTE FUNCTION refresh_sale_total();
