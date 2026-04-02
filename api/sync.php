<?php
declare(strict_types=1);

require_once __DIR__ . "/helpers.php";

$userId = require_login();
$raw = file_get_contents("php://input");
if (!$raw) {
  file_put_contents(__DIR__ . "/sync.log", date("c") . " EMPTY BODY\n", FILE_APPEND);
  respond(["message" => "Empty request body"], 400);
}
$data = json_decode($raw, true);
if (!is_array($data)) {
  file_put_contents(__DIR__ . "/sync.log", date("c") . " INVALID JSON: " . $raw . "\n", FILE_APPEND);
  respond(["message" => "Invalid JSON"], 400);
}

$user = $data["user"] ?? [];
if ($user) {
  $name = trim($user["name"] ?? "");
  $gender = $user["gender"] ?? "";
  $age = (int) ($user["age"] ?? 0);
  $dob = $user["dob"] ?? "";
  $profileImage = $user["profileImage"] ?? "";
  $update = $pdo->prepare("UPDATE users SET name = ?, gender = ?, age = ?, dob = ?, profile_image = ? WHERE id = ?");
  $update->execute([$name, $gender, $age, $dob, $profileImage, $userId]);
}

$habits = $data["habits"] ?? [];
$habitIds = [];
if ($habits) {
  $upsertHabit = $pdo->prepare("INSERT INTO habits (user_id, client_id, name, enabled_days, created_at) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), enabled_days = VALUES(enabled_days)");
  foreach ($habits as $habit) {
    $clientId = $habit["id"] ?? uuid();
    $habitIds[] = $clientId;
    $enabledDays = json_encode($habit["enabledDays"] ?? [true, true, true, true, true, true, true]);
    $createdAt = $habit["createdAt"] ?? date("Y-m-d");
    $upsertHabit->execute([$userId, $clientId, $habit["name"], $enabledDays, $createdAt]);
  }
}

if ($habitIds) {
  $placeholders = implode(",", array_fill(0, count($habitIds), "?"));
  $deleteHabits = $pdo->prepare("DELETE FROM habits WHERE user_id = ? AND client_id NOT IN ($placeholders)");
  $deleteHabits->execute(array_merge([$userId], $habitIds));
} else {
  $pdo->prepare("DELETE FROM habits WHERE user_id = ?")->execute([$userId]);
}

$checks = $data["checks"] ?? [];
if (empty($checks)) {
  file_put_contents(
    __DIR__ . "/sync.log",
    date("c") . " CHECKS EMPTY keys=" . implode(",", array_keys($data)) . " raw_len=" . strlen($raw) . "\n",
    FILE_APPEND
  );
}

// Keep DB logs exactly in sync with the client payload so stale rows
// (especially future default rows) do not survive refreshes.
$pdo->prepare("DELETE FROM habit_logs WHERE user_id = ?")->execute([$userId]);

if ($checks) {
  $upsertLog = $pdo->prepare("INSERT INTO habit_logs (user_id, habit_client_id, log_date, done, enabled) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE done = VALUES(done), enabled = VALUES(enabled)");
  foreach ($checks as $date => $entries) {
    foreach ($entries as $habitId => $entry) {
      $done = !empty($entry["done"]) ? 1 : 0;
      $enabled = !empty($entry["enabled"]) ? 1 : 0;
      $upsertLog->execute([$userId, $habitId, $date, $done, $enabled]);
    }
  }
}

$goals = $data["goals"] ?? [];
if ($goals) {
  $upsertGoal = $pdo->prepare("INSERT INTO goals (user_id, client_id, habit_client_id, target_days, month_key, created_at) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE habit_client_id = VALUES(habit_client_id), target_days = VALUES(target_days), month_key = VALUES(month_key)");
  foreach ($goals as $goal) {
    $clientId = $goal["id"] ?? uuid();
    $target = (int) ($goal["target"] ?? 0);
    $createdAt = $goal["createdAt"] ?? date("Y-m-d");
    $upsertGoal->execute([$userId, $clientId, $goal["habitId"], $target, $goal["monthKey"], $createdAt]);
  }
}

$analyticsRows = [];
$weeklyBuckets = [];
$monthlyBuckets = [];

$logStmt = $pdo->prepare("SELECT log_date, done, enabled FROM habit_logs WHERE user_id = ? ORDER BY log_date");
$logStmt->execute([$userId]);
$dailyMap = [];
foreach ($logStmt->fetchAll() as $row) {
  $date = $row["log_date"];
  if (!isset($dailyMap[$date])) {
    $dailyMap[$date] = ["completed" => 0, "total" => 0];
  }
  if ((int) $row["enabled"] === 1) {
    $dailyMap[$date]["total"] += 1;
    if ((int) $row["done"] === 1) {
      $dailyMap[$date]["completed"] += 1;
    }
  }
}

foreach ($dailyMap as $date => $vals) {
  $percentage = $vals["total"] === 0 ? 0 : (int) round(($vals["completed"] / $vals["total"]) * 100);
  $label = date("M j, Y", strtotime($date));
  $analyticsRows[] = [$userId, "daily_progress", $date, $date, $label, $vals["completed"], $vals["total"], $percentage];

  $dayOfWeek = (int) date("w", strtotime($date)); // 0=Sun
  $weekStart = date("Y-m-d", strtotime($date . " -{$dayOfWeek} days"));
  if (!isset($weeklyBuckets[$weekStart])) {
    $weeklyBuckets[$weekStart] = ["completed" => 0, "total" => 0];
  }
  $weeklyBuckets[$weekStart]["completed"] += $vals["completed"];
  $weeklyBuckets[$weekStart]["total"] += $vals["total"];

  $monthStart = date("Y-m-01", strtotime($date));
  if (!isset($monthlyBuckets[$monthStart])) {
    $monthlyBuckets[$monthStart] = ["completed" => 0, "total" => 0];
  }
  $monthlyBuckets[$monthStart]["completed"] += $vals["completed"];
  $monthlyBuckets[$monthStart]["total"] += $vals["total"];
}

foreach ($weeklyBuckets as $weekStart => $vals) {
  $weekEnd = date("Y-m-d", strtotime($weekStart . " +6 days"));
  $percentage = $vals["total"] === 0 ? 0 : (int) round(($vals["completed"] / $vals["total"]) * 100);
  $label = "Wk of " . date("M j", strtotime($weekStart));
  $analyticsRows[] = [$userId, "weekly_progress", $weekStart, $weekEnd, $label, $vals["completed"], $vals["total"], $percentage];
}

foreach ($monthlyBuckets as $monthStart => $vals) {
  $monthEnd = date("Y-m-t", strtotime($monthStart));
  $percentage = $vals["total"] === 0 ? 0 : (int) round(($vals["completed"] / $vals["total"]) * 100);
  $label = date("M Y", strtotime($monthStart));
  $analyticsRows[] = [$userId, "monthly_progress", $monthStart, $monthEnd, $label, $vals["completed"], $vals["total"], $percentage];
}

// Persist analytics for this user (replace all to avoid duplicates).
try {
  $pdo->prepare("DELETE FROM analytics WHERE user_id = ?")->execute([$userId]);
  if ($analyticsRows) {
    $insertAnalytics = $pdo->prepare("INSERT INTO analytics (user_id, chart_key, period_start, period_end, period_label, completed, total, percentage) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    foreach ($analyticsRows as $row) {
      $insertAnalytics->execute($row);
    }
  }
} catch (PDOException $e) {
  file_put_contents(__DIR__ . "/sync.log", date("c") . " ANALYTICS ERROR " . $e->getMessage() . "\n", FILE_APPEND);
}

$habitCount = (int) $pdo->query("SELECT COUNT(*) FROM habits WHERE user_id = {$userId}")->fetchColumn();
$logCount = (int) $pdo->query("SELECT COUNT(*) FROM habit_logs WHERE user_id = {$userId}")->fetchColumn();
$goalCount = (int) $pdo->query("SELECT COUNT(*) FROM goals WHERE user_id = {$userId}")->fetchColumn();
$analyticsCount = 0;
try {
  $analyticsCount = (int) $pdo->query("SELECT COUNT(*) FROM analytics WHERE user_id = {$userId}")->fetchColumn();
} catch (PDOException $e) {
  file_put_contents(__DIR__ . "/sync.log", date("c") . " ANALYTICS COUNT ERROR " . $e->getMessage() . "\n", FILE_APPEND);
}

$summary = [
  "message" => "synced",
  "habits" => is_array($habits) ? count($habits) : 0,
  "checks" => is_array($checks) ? count($checks) : 0,
  "checks_keys" => is_array($checks) ? array_slice(array_keys($checks), 0, 3) : [],
  "goals" => is_array($goals) ? count($goals) : 0,
  "db_habits" => $habitCount,
  "db_logs" => $logCount,
  "db_goals" => $goalCount,
  "db_analytics" => $analyticsCount,
];
file_put_contents(__DIR__ . "/sync.log", date("c") . " OK " . json_encode($summary) . "\n", FILE_APPEND);
respond($summary);
