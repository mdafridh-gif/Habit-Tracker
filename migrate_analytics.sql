-- Run this once in phpMyAdmin (SQL tab)
ALTER TABLE analytics
  ADD COLUMN chart_key VARCHAR(40) NOT NULL,
  ADD COLUMN period_start DATE NOT NULL,
  ADD COLUMN period_end DATE NOT NULL,
  ADD COLUMN period_label VARCHAR(40) NOT NULL;
