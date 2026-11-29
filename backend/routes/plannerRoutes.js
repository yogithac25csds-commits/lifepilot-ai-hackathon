
const express = require("express");
const db = require("../database");
const { generatePlan } = require("../planner/plannerEngine");

const router = express.Router();

// Generate schedule preview
router.post("/generate", (req, res) => {
  try {
    const plan = generatePlan(req.body);

    res.json({
      success: true,
      plan
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Generate and save approved schedule
router.post("/save", (req, res) => {
  try {
    const plan = generatePlan(req.body);

    const insertBlock = db.prepare(`
      INSERT INTO planner_blocks (
        taskId,
        planDate,
        startTime,
        endTime,
        title,
        blockType,
        approved,
        createdAt
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const savePlan = db.transaction(() => {
      db.prepare(`
        DELETE FROM planner_blocks
        WHERE planDate = ?
      `).run(plan.planDate);

      const now = new Date().toISOString();

      for (const block of plan.blocks) {
        insertBlock.run(
          block.taskId,
          block.planDate,
          block.startTime,
          block.endTime,
          block.title,
          block.blockType,
          1,
          now
        );
      }
    });

    savePlan();

    // Retrieve saved blocks with correct task information
    const blocks = db.prepare(`
      SELECT
        planner_blocks.*,
        tasks.priority,
        tasks.completed
      FROM planner_blocks
      LEFT JOIN tasks
        ON planner_blocks.taskId = tasks.id
      WHERE planner_blocks.planDate = ?
      ORDER BY planner_blocks.startTime
    `).all(plan.planDate);

    res.json({
      success: true,
      message: "Schedule saved successfully.",
      plan: {
        ...plan,
        blocks
      }
    });

  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Retrieve saved schedule
router.get("/:date", (req, res) => {
  try {
    const { date } = req.params;

    const blocks = db.prepare(`
      SELECT
        planner_blocks.*,
        tasks.priority,
        tasks.completed
      FROM planner_blocks
      LEFT JOIN tasks
        ON planner_blocks.taskId = tasks.id
      WHERE planner_blocks.planDate = ?
      ORDER BY planner_blocks.startTime
    `).all(date);

    res.json({
      success: true,
      planDate: date,
      blocks
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Clear saved schedule
router.delete("/:date", (req, res) => {
  try {
    const { date } = req.params;

    const result = db.prepare(`
      DELETE FROM planner_blocks
      WHERE planDate = ?
    `).run(date);

    res.json({
      success: true,
      message: "Schedule cleared successfully.",
      deletedBlocks: result.changes
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;
