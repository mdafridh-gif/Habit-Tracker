CREATE DATABASE IF NOT EXISTS habitflow_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE habitflow_db;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  client_id VARCHAR(36) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  gender VARCHAR(10) NOT NULL,
  age INT NOT NULL,
  dob DATE NOT NULL,
  created_at DATE NOT NULL,
  start_day DATE DEFAULT NULL,
  profile_image LONGTEXT DEFAULT NULL,
  created_ts TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS habits (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  client_id VARCHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  enabled_days JSON NOT NULL,
  created_at DATE NOT NULL,
  UNIQUE KEY uniq_habit (user_id, client_id),
  CONSTRAINT fk_habits_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS habit_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  habit_client_id VARCHAR(36) NOT NULL,
  log_date DATE NOT NULL,
  done TINYINT(1) NOT NULL DEFAULT 0,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uniq_log (user_id, habit_client_id, log_date),
  CONSTRAINT fk_logs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS goals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  client_id VARCHAR(36) NOT NULL,
  habit_client_id VARCHAR(36) NOT NULL,
  target_days INT NOT NULL,
  month_key VARCHAR(7) NOT NULL,
  created_at DATE NOT NULL,
  UNIQUE KEY uniq_goal (user_id, client_id),
  CONSTRAINT fk_goals_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS analytics (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  chart_key VARCHAR(40) NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  period_label VARCHAR(40) NOT NULL,
  completed INT NOT NULL,
  total INT NOT NULL,
  percentage INT NOT NULL,
  created_ts TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_analytics_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
