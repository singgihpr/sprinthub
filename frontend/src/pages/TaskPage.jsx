import React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { TaskDetail } from "@/components/TaskDetailPanel";
import useTaskData from "@/lib/useTaskData";

// Full-page view of one task: /tasks/:taskId
export default function TaskPage() {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const { tasks, projects, members, sprints, load, loaded } = useTaskData();
  const task = tasks.find((t) => t.task_id === taskId);

  if (!loaded) return <div className="p-8 text-sm text-slate-500">Loading…</div>;
  if (!task) {
    return (
      <div className="p-8 text-sm text-slate-600">
        This task does not exist or you do not have access to it.{" "}
        <button type="button" className="text-indigo-600 hover:underline" onClick={() => navigate("/tasks")}>Back to tasks</button>
      </div>
    );
  }
  return (
    <div className="h-full bg-white" data-testid="task-page">
      <TaskDetail
        key={task.task_id} task={task} variant="page"
        allTasks={tasks} projects={projects} members={members} sprints={sprints}
        onOpenTask={(t) => navigate(`/tasks/${t.task_id}`)}
        onClose={() => navigate("/tasks")}
        onChanged={load}
      />
    </div>
  );
}
