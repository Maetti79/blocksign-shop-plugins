-- Sanitize credentials and hold inherited requests when Odoo neutralizes a copied database.
UPDATE res_company SET blocksign_api_key = NULL WHERE blocksign_api_key IS NOT NULL;

UPDATE blocksign_request
   SET phase = 'review', next_check = NULL, last_error = NULL
 WHERE next_check IS NOT NULL;
