import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  Pencil,
  Trash2,
} from 'lucide-react';
import { WORKFLOW_STAGES } from '../lib/syncLogic';
import {
  computeStageColumnStats,
  formatTaskDateTime,
  getAdjacentWorkflowStage,
  type UpdateTaskInput,
} from '../utils/taskHelpers';
import { TaskEditForm } from './TaskEditForm';
import type { TaskItem, WorkflowStage } from '../state/stateTypes';

interface TaskBoardProps {
  tasks: TaskItem[];
  selectedTasks: number[];
  onToggleTaskSelected: (taskId: number) => void;
  onToggleTaskCompleted: (taskId: number) => void;
  onChangeTaskStage: (taskId: number, stage: WorkflowStage) => void;
  onUpdateTask: (taskId: number, updates: UpdateTaskInput) => void;
  onDeleteTask: (taskId: number) => void;
}

export function TaskBoard({
  tasks,
  selectedTasks,
  onToggleTaskSelected,
  onToggleTaskCompleted,
  onChangeTaskStage,
  onUpdateTask,
  onDeleteTask,
}: TaskBoardProps) {
  const [draggedTaskId, setDraggedTaskId] = useState<number | null>(null);
  const [dropTargetStage, setDropTargetStage] = useState<WorkflowStage | null>(null);
  const [expandedCardIds, setExpandedCardIds] = useState<number[]>([]);
  const [editingTaskId, setEditingTaskId] = useState<number | null>(null);
  const [brokenImageTaskIds, setBrokenImageTaskIds] = useState<number[]>([]);

  const toggleExpandCard = (taskId: number) => {
    setExpandedCardIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId]
    );
  };

  const handleDragStart = (e: React.DragEvent, taskId: number) => {
    setDraggedTaskId(taskId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(taskId));
  };

  const handleDragOverColumn = (e: React.DragEvent, stage: WorkflowStage) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropTargetStage !== stage) {
      setDropTargetStage(stage);
    }
  };

  const handleDropOnColumn = (e: React.DragEvent, targetStage: WorkflowStage) => {
    e.preventDefault();
    const rawId = e.dataTransfer.getData('text/plain');
    const parsedId = rawId ? Number(rawId) : draggedTaskId;
    setDropTargetStage(null);
    setDraggedTaskId(null);

    if (parsedId && Number.isInteger(parsedId)) {
      const task = tasks.find((t) => t.id === parsedId);
      if (task && task.stage !== targetStage) {
        onChangeTaskStage(parsedId, targetStage);
      }
    }
  };

  const handleSaveEdit = (taskId: number, updates: UpdateTaskInput) => {
    onUpdateTask(taskId, updates);
    setEditingTaskId(null);
  };

  return (
    <div
      data-testid="task-board"
      className="grid grid-cols-1 sm:flex sm:overflow-x-auto gap-3 pb-2"
    >
      {WORKFLOW_STAGES.map((stage) => {
        const stats = computeStageColumnStats(tasks, stage);
        const isDropTarget = dropTargetStage === stage;

        return (
          <section
            key={stage}
            aria-label={`${stage} stage column`}
            data-testid={`board-column-${stage}`}
            onDragOver={(e) => handleDragOverColumn(e, stage)}
            onDragLeave={() => {
              if (dropTargetStage === stage) setDropTargetStage(null);
            }}
            onDrop={(e) => handleDropOnColumn(e, stage)}
            className={`sm:w-56 sm:shrink-0 rounded-lg border p-3 flex flex-col gap-2.5 transition-colors ${
              isDropTarget
                ? 'border-blue-500 bg-blue-50/40'
                : 'border-slate-200 bg-slate-50/70'
            }`}
          >
            {/* Column Header */}
            <header className="flex items-center justify-between gap-2 px-0.5 pb-1 border-b border-slate-200/80">
              <h3 className="text-xs font-semibold text-slate-900 capitalize truncate">
                {stage}
              </h3>
              <span
                data-testid={`board-column-count-${stage}`}
                className={`font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0 ${
                  stats.total > 0 && stats.completed === stats.total
                    ? 'text-emerald-700 font-medium'
                    : 'text-slate-500'
                }`}
              >
                {stats.progressLabel}
              </span>
            </header>

            {/* Stage Cards */}
            {stats.tasks.length === 0 ? (
              <div className="py-6 px-2 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-md bg-white/50">
                Drop task here
              </div>
            ) : (
              <div className="space-y-2.5">
                {stats.tasks.map((task) => {
                  const isSelected = selectedTasks.includes(task.id);
                  const isExpanded = expandedCardIds.includes(task.id);
                  const isEditing = editingTaskId === task.id;
                  const prevStage = getAdjacentWorkflowStage(task.stage, 'prev');
                  const nextStage = getAdjacentWorkflowStage(task.stage, 'next');
                  const hasBrokenImage = brokenImageTaskIds.includes(task.id);

                  return (
                    <article
                      key={task.id}
                      draggable={!isEditing}
                      onDragStart={(e) => handleDragStart(e, task.id)}
                      onDragEnd={() => {
                        setDraggedTaskId(null);
                        setDropTargetStage(null);
                      }}
                      data-testid={`board-card-${task.id}`}
                      className={`rounded-md border bg-white p-3 space-y-2.5 transition-colors ${
                        isSelected ? 'border-blue-300 bg-blue-50/20' : 'border-slate-200'
                      } ${draggedTaskId === task.id ? 'opacity-60' : ''}`}
                    >
                      {isEditing ? (
                        <TaskEditForm
                          task={task}
                          compact
                          onSave={handleSaveEdit}
                          onCancel={() => setEditingTaskId(null)}
                        />
                      ) : (
                        <>
                          {/* Card Header Row */}
                          <div className="flex items-start gap-2">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => onToggleTaskSelected(task.id)}
                              aria-label={`Select task ${task.title}`}
                              className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600 shrink-0"
                            />
                            <button
                              type="button"
                              onClick={() => toggleExpandCard(task.id)}
                              aria-expanded={isExpanded}
                              data-testid={`board-card-header-${task.id}`}
                              className="flex items-start gap-1 min-w-0 flex-1 text-left group"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                              )}
                              <span
                                className={`text-xs font-medium leading-snug break-words ${
                                  task.completed
                                    ? 'line-through text-slate-400'
                                    : 'text-slate-900 group-hover:text-blue-700'
                                }`}
                              >
                                {task.title}
                              </span>
                            </button>
                          </div>

                          {/* Metadata Line */}
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 pl-5">
                            <span className="capitalize">{task.priority}</span>
                            {task.imageDataUrl && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-slate-500">
                                  <ImageIcon className="w-3 h-3" aria-hidden="true" />
                                  <span>Image</span>
                                </span>
                              </>
                            )}
                            {task.createdAt && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums truncate">
                                  {formatTaskDateTime(task.createdAt)}
                                </span>
                              </>
                            )}
                          </div>

                          {/* Expanded Card Summary, Image & Metadata */}
                          {isExpanded && (
                            <div
                              data-testid={`board-card-details-${task.id}`}
                              className="pl-5 pt-1 space-y-2 border-t border-slate-100"
                            >
                              {task.summary ? (
                                <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                                  {task.summary}
                                </p>
                              ) : (
                                <p className="text-[11px] text-slate-400 italic">
                                  No summary added.
                                </p>
                              )}

                              {task.imageDataUrl && (
                                hasBrokenImage ? (
                                  <div className="rounded border border-slate-200 bg-slate-50 p-2 flex items-center gap-1.5 text-[11px] text-slate-500">
                                    <ImageIcon className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                                    <span className="truncate">{task.imageName || 'Image unavailable'}</span>
                                  </div>
                                ) : (
                                  <img
                                    src={task.imageDataUrl}
                                    alt={task.imageName || task.title}
                                    referrerPolicy="no-referrer"
                                    onError={() =>
                                      setBrokenImageTaskIds((prev) =>
                                        prev.includes(task.id) ? prev : [...prev, task.id]
                                      )
                                    }
                                    className="max-h-36 w-full rounded border border-slate-200 object-contain bg-slate-50"
                                  />
                                )
                              )}

                              {task.updatedAt && (
                                <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                                  Edited {formatTaskDateTime(task.updatedAt)}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Card Footer Controls: Complete + Quick Stage Move + Edit + Delete */}
                          <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => onToggleTaskCompleted(task.id)}
                              className="text-[11px] font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap"
                            >
                              {task.completed ? 'Reopen' : 'Complete'}
                            </button>

                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={!prevStage}
                                onClick={() => prevStage && onChangeTaskStage(task.id, prevStage)}
                                aria-label={
                                  prevStage
                                    ? `Move ${task.title} to ${prevStage}`
                                    : `Cannot move ${task.title} earlier`
                                }
                                title={prevStage ? `Move to ${prevStage}` : undefined}
                                data-testid={`board-move-prev-${task.id}`}
                                className="p-1 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none"
                              >
                                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={!nextStage}
                                onClick={() => nextStage && onChangeTaskStage(task.id, nextStage)}
                                aria-label={
                                  nextStage
                                    ? `Move ${task.title} to ${nextStage}`
                                    : `Cannot move ${task.title} further`
                                }
                                title={nextStage ? `Move to ${nextStage}` : undefined}
                                data-testid={`board-move-next-${task.id}`}
                                className="p-1 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none"
                              >
                                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTaskId(task.id)}
                                aria-label={`Edit task ${task.title}`}
                                data-testid={`board-edit-btn-${task.id}`}
                                className="p-1 rounded text-slate-500 hover:text-blue-700 hover:bg-slate-100"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteTask(task.id)}
                                aria-label={`Delete task ${task.title}`}
                                className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-slate-100"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
