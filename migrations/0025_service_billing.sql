ALTER TABLE services DROP CONSTRAINT services_billing_check,
    ADD CONSTRAINT services_billing_check CHECK (
        billing IN ('unknown','free','monthly','annual','usage','once','estimate','sponsored')
    );
