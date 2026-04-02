<?php
declare(strict_types=1);

require_once __DIR__ . "/config.php";

session_start();
header("Content-Type: application/json");

function json_input(): array {
  $raw = file_get_contents("php://input");
  if (!$raw) return [];
  $data = json_decode($raw, true);
  return is_array($data) ? $data : [];
}

function respond(array $payload, int $code = 200): void {
  http_response_code($code);
  echo json_encode($payload);
  exit;
}

function require_login(): int {
  if (empty($_SESSION["user_id"])) {
    respond(["message" => "Unauthorized"], 401);
  }
  return (int) $_SESSION["user_id"];
}

function uuid(): string {
  $data = random_bytes(16);
  $data[6] = chr(ord($data[6]) & 0x0f | 0x40);
  $data[8] = chr(ord($data[8]) & 0x3f | 0x80);
  return vsprintf("%s%s-%s-%s-%s-%s%s%s", str_split(bin2hex($data), 4));
}
