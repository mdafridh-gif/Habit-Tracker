<?php
declare(strict_types=1);

$db = [
  "host" => "127.0.0.1",
  "name" => "habitflow_db",
  "user" => "root",
  "pass" => "",
];

$dsn = "mysql:host={$db['host']};dbname={$db['name']};charset=utf8mb4";
$options = [
  PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
  PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
];

$pdo = new PDO($dsn, $db["user"], $db["pass"], $options);
