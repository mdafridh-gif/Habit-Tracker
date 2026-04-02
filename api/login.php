<?php
declare(strict_types=1);

require_once __DIR__ . "/helpers.php";

$data = json_input();
$name = trim($data["name"] ?? "");
$password = (string) ($data["password"] ?? "");

if ($name === "" || $password === "") {
  respond(["message" => "Missing credentials"], 400);
}

$stmt = $pdo->prepare("SELECT id, password_hash, start_day, created_at FROM users WHERE name = ? LIMIT 1");
$stmt->execute([$name]);
$user = $stmt->fetch();

if (!$user || !password_verify($password, $user["password_hash"])) {
  respond(["message" => "Invalid credentials"], 401);
}

$_SESSION["user_id"] = (int) $user["id"];

if (!$user["start_day"]) {
  $update = $pdo->prepare("UPDATE users SET start_day = ? WHERE id = ?");
  $update->execute([$user["created_at"], $user["id"]]);
}

respond(["message" => "ok"]);
