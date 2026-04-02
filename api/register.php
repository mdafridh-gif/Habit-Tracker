<?php
declare(strict_types=1);

require_once __DIR__ . "/helpers.php";

$data = json_input();
$name = trim($data["name"] ?? "");
$password = (string) ($data["password"] ?? "");
$gender = (string) ($data["gender"] ?? "");
$age = (int) ($data["age"] ?? 0);
$dob = (string) ($data["dob"] ?? "");

if ($name === "" || $password === "" || $gender === "" || $age <= 0 || $dob === "") {
  respond(["message" => "Missing required fields"], 400);
}

$stmt = $pdo->prepare("SELECT id FROM users WHERE name = ? LIMIT 1");
$stmt->execute([$name]);
if ($stmt->fetch()) {
  respond(["message" => "Name already exists"], 409);
}

$clientId = uuid();
$hash = password_hash($password, PASSWORD_DEFAULT);
$createdAt = date("Y-m-d");

$insert = $pdo->prepare("INSERT INTO users (client_id, name, password_hash, gender, age, dob, created_at, start_day) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
$insert->execute([$clientId, $name, $hash, $gender, $age, $dob, $createdAt, $createdAt]);

respond(["message" => "registered"]);
