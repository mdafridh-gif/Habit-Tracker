<?php
declare(strict_types=1);

require_once __DIR__ . "/helpers.php";

$log = function (string $message): void {
  file_put_contents(__DIR__ . "/bootstrap.log", date("c") . " " . $message . "\n", FILE_APPEND);
};

$userId = require_login();
$log("user_id={$userId} request");

$userStmt = $pdo->prepare("SELECT client_id, name, gender, age, dob, created_at, start_day, profile_image FROM users WHERE id = ? LIMIT 1");
$userStmt->execute([$userId]);
$user = $userStmt->fetch();

$habitStmt = $pdo->prepare("SELECT client_id, name, enabled_days, created_at FROM habits WHERE user_id = ?");
$habitStmt->execute([$userId]);
$habits = [];
foreach ($habitStmt->fetchAll() as $row) {
  $habits[] = [
    "id" => $row["client_id"],
    "name" => $row["name"],
    "enabledDays" => json_decode($row["enabled_days"], true) ?: [true, true, true, true, true, true, true],
    "createdAt" => $row["created_at"],
  ];
}

$logStmt = $pdo->prepare("SELECT habit_client_id, log_date, done, enabled FROM habit_logs WHERE user_id = ?");
$logStmt->execute([$userId]);
$checks = [];
foreach ($logStmt->fetchAll() as $row) {
  $date = $row["log_date"];
  if (!isset($checks[$date])) $checks[$date] = [];
  $checks[$date][$row["habit_client_id"]] = [
    "done" => (bool) $row["done"],
    "enabled" => (bool) $row["enabled"],
  ];
}

$goalStmt = $pdo->prepare("SELECT client_id, habit_client_id, target_days, month_key, created_at FROM goals WHERE user_id = ?");
$goalStmt->execute([$userId]);
$goals = [];
foreach ($goalStmt->fetchAll() as $row) {
  $goals[] = [
    "id" => $row["client_id"],
    "habitId" => $row["habit_client_id"],
    "target" => (int) $row["target_days"],
    "monthKey" => $row["month_key"],
    "createdAt" => $row["created_at"],
  ];
}

$analytics = [];
try {
  $analyticsStmt = $pdo->prepare("SELECT chart_key, period_start, period_end, period_label, completed, total, percentage FROM analytics WHERE user_id = ? ORDER BY period_start");
  $analyticsStmt->execute([$userId]);
  foreach ($analyticsStmt->fetchAll() as $row) {
    $analytics[] = [
      "chartKey" => $row["chart_key"],
      "periodStart" => $row["period_start"],
      "periodEnd" => $row["period_end"],
      "periodLabel" => $row["period_label"],
      "completed" => (int) $row["completed"],
      "total" => (int) $row["total"],
      "percentage" => (int) $row["percentage"],
    ];
  }
} catch (PDOException $e) {
  $log("analytics schema missing: " . $e->getMessage());
}

$userPayload = [
  "id" => $user["client_id"],
  "name" => $user["name"],
  "gender" => $user["gender"],
  "age" => (int) $user["age"],
  "dob" => $user["dob"],
  "createdAt" => $user["created_at"],
  "startDay" => $user["start_day"],
  "profileImage" => $user["profile_image"],
];

respond([
  "user" => $userPayload,
  "habits" => $habits,
  "checks" => $checks,
  "goals" => $goals,
  "analytics" => $analytics,
]);
$log("ok habits=" . count($habits) . " checks=" . count($checks) . " goals=" . count($goals));
