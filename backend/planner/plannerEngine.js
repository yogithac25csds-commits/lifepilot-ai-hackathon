const db = require("../database");

function timeToMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(total) {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;

  return (
    String(hours).padStart(2, "0") +
    ":" +
    String(minutes).padStart(2, "0")
  );
}

function isValidTime(time) {
  return (
    typeof time === "string" &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  );
}

function isValidDate(date) {
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  ) {
    return false;
  }

  const parsed = new Date(date + "T00:00:00Z");

  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
  );
}

function getPriorityScore(task, planDate) {
  const priorities = {
    High: 30,
    Medium: 20,
    Low: 10
  };

  let score = priorities[task.priority] || 10;

  if (task.dueDate && isValidDate(task.dueDate)) {
    const days = Math.round(
      (new Date(task.dueDate) - new Date(planDate)) /
      86400000
    );

    if (days < 0) score += 100;
    else if (days === 0) score += 80;
    else if (days === 1) score += 60;
    else if (days <= 3) score += 40;
    else if (days <= 7) score += 20;
  }

  return score;
}

function generatePlan({
  planDate,
  startTime,
  endTime,
  breakMinutes = 10
}) {
  if (!isValidDate(planDate)) {
    throw new Error("Invalid planning date.");
  }

  if (!isValidTime(startTime) || !isValidTime(endTime)) {
    throw new Error("Invalid planning time.");
  }

  if (
    !Number.isInteger(breakMinutes) ||
    breakMinutes < 0 ||
    breakMinutes > 60
  ) {
    throw new Error("Invalid break duration.");
  }

  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);

  if (end <= start) {
    throw new Error(
      "End time must be later than start time."
    );
  }

  const tasks = db.prepare(`
    SELECT *
    FROM tasks
    WHERE completed = 0
  `).all();

  tasks.sort(
    (a, b) =>
      getPriorityScore(b, planDate) -
      getPriorityScore(a, planDate) ||
      a.id - b.id
  );

  const blocks = [];
  const unscheduled = [];

  let current = start;
  let taskMinutes = 0;

  for (const task of tasks) {
    const estimate = Number(task.estimatedMinutes);

    const duration =
      Number.isInteger(estimate) && estimate > 0
        ? estimate
        : 45;

    const needsBreak = blocks.length > 0;

    const taskStart =
      current + (needsBreak ? breakMinutes : 0);

    const taskEnd = taskStart + duration;

    if (taskEnd > end) {
      unscheduled.push({
        taskId: task.id,
        title: task.title,
        reason: "Insufficient available time."
      });

      continue;
    }

    if (
      task.dueDate === planDate &&
      isValidTime(task.dueTime) &&
      taskEnd > timeToMinutes(task.dueTime)
    ) {
      unscheduled.push({
        taskId: task.id,
        title: task.title,
        reason: "Cannot finish before deadline."
      });

      continue;
    }

    if (needsBreak && breakMinutes > 0) {
      blocks.push({
        taskId: null,
        title: "Short Break",
        planDate,
        startTime: minutesToTime(current),
        endTime: minutesToTime(taskStart),
        blockType: "break",
        approved: 0
      });
    }

    blocks.push({
      taskId: task.id,
      title: task.title,
      planDate,
      startTime: minutesToTime(taskStart),
      endTime: minutesToTime(taskEnd),
      blockType: "task",
      priority: task.priority,
      approved: 0
    });

    current = taskEnd;
    taskMinutes += duration;
  }

  return {
    planDate,
    startTime,
    endTime,
    blocks,
    unscheduled,
    summary: {
      totalTasks: tasks.length,
      scheduledTasks: blocks.filter(
        block => block.blockType === "task"
      ).length,
      unscheduledTasks: unscheduled.length,
      availableMinutes: end - start,
      taskMinutes,
      remainingMinutes: end - current,
      conflicts: 0
    }
  };
}

module.exports = {
  generatePlan,
  getPriorityScore,
  timeToMinutes,
  minutesToTime
};