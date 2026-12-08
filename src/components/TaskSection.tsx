import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  ImagePlus,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { WORKFLOW_STAGES } from '../lib/syncLogic';
import {
  compressImageFileToDataUrl,
  formatTaskDateTime,
  type UpdateTaskInput,
} from '../utils/taskHelpers';
import { TaskBoard } from './TaskBoard';
import { TaskEditForm } from './TaskEditForm';
import type {
  TaskFilter,
  TaskItem,
  TaskSort,
  TaskViewMode,
  WorkflowStage,
} from '../state/stateTypes';

interface TaskSectionProps {
  tasks: TaskItem[];
  visibleTasks: TaskItem[];
  boardTasks: TaskItem[];
  selectedTasks: number[];
  stageCounts: Record<WorkflowStage, number>;
  taskStageFilter: WorkflowStage | 'all';
  taskFilter: TaskFilter;
  taskSort: TaskSort;
  taskViewMode: TaskViewMode;
  searchQuery: string;
  defaultStage: WorkflowStage;
  onAddTask: (payload: {
    title: string;
    summary?: string;
    imageDataUrl?: string;
    imageName?: string;
    stage: WorkflowStage;
    priority: TaskItem['priority'];
  }) => void;
  onUpdateTask: (taskId: number, updates: UpdateTaskInput) => void;
  onToggleTaskSelected: (taskId: number) => void;
  onToggleTaskCompleted: (taskId: number) => void;
  onChangeTaskStage: (taskId: number, stage: WorkflowStage) => void;
  onDeleteTask: (taskId: number) => void;
  onChangeStageFilter: (stage: WorkflowStage | 'all') => void;
  onChangeTaskFilter: (filter: TaskFilter) => void;
  onChangeSearchQuery: (query: string) => void;
  onChangeTaskSort: (sort: TaskSort) => void;
  onChangeTaskViewMode: (mode: TaskViewMode) => void;
}

export function TaskSection({
  tasks,
  visibleTasks,
  boardTasks,
  selectedTasks,
  stageCounts,
  taskStageFilter,
  taskFilter,
  taskSort,
  taskViewMode,
  searchQuery,
  defaultStage,
  onAddTask,
  onUpdateTask,
  onToggleTaskSelected,
  onToggleTaskCompleted,
  onChangeTaskStage,
  onDeleteTask,
  onChangeStageFilter,
  onChangeTaskFilter,
  onChangeSearchQuery,
  onChangeTaskSort,
  onChangeTaskViewMode,
}: TaskSectionProps) {
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [stage, setStage] = useState<WorkflowStage>(defaultStage);
  const [priority, setPriority] = useState<TaskItem['priority']>('medium');
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>(undefined);
  const [imageName, setImageName] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [processingImage, setProcessingImage] = useState(false);
  const [expandedTaskIds, setExpandedTaskIds] = useState<number[]>([]);
  const [editingTaskId, setEditingTaskId] = useState<number | null>(null);
  const [brokenImageTaskIds, setBrokenImageTaskIds] = useState<number[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setStage(defaultStage);
  }, [defaultStage]);

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    setProcessingImage(true);
    try {
      const processed = await compressImageFileToDataUrl(file);
      setImageDataUrl(processed.dataUrl);
      setImageName(processed.fileName);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to attach the selected image.');
      setImageDataUrl(undefined);
      setImageName(undefined);
    } finally {
      setProcessingImage(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveStagedImage = () => {
    setImageDataUrl(undefined);
    setImageName(undefined);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!title.trim()) {
      setFormError('Please enter a task name.');
      return;
    }

    onAddTask({
      title: title.trim(),
      summary: summary.trim() || undefined,
      imageDataUrl,
      imageName,
      stage,
      priority,
    });

    setTitle('');
    setSummary('');
    setImageDataUrl(undefined);
    setImageName(undefined);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const toggleExpandTask = (taskId: number) => {
    setExpandedTaskIds((prev) => {
      const nextExpanded = !prev.includes(taskId);
      if (!nextExpanded && editingTaskId === taskId) {
        setEditingTaskId(null);
      }
      return nextExpanded ? [...prev, taskId] : prev.filter((id) => id !== taskId);
    });
  };

  const handleSaveTaskEdit = (taskId: number, updates: UpdateTaskInput) => {
    onUpdateTask(taskId, updates);
    setEditingTaskId(null);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
      {/* Structured Add Task Composer: Name + Summary + Optional Image + Stage + Priority */}
      <form onSubmit={handleSubmit} className="space-y-3" data-testid="add-task-form">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="flex-1">
            <label htmlFor="new-task-title" className="sr-only">
              Task name
            </label>
            <input
              id="new-task-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="Task name (required)..."
              aria-label="Task name"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={stage}
            onChange={(e) => setStage(e.target.value as WorkflowStage)}
            aria-label="New task stage"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 bg-white capitalize"
          >
            {WORKFLOW_STAGES.map((s) => (
              <option key={s} value={s}>
                Stage: {s}
              </option>
            ))}
          </select>

          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskItem['priority'])}
            aria-label="New task priority"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 bg-white"
          >
            <option value="high">High priority</option>
            <option value="medium">Medium priority</option>
            <option value="low">Low priority</option>
          </select>
        </div>

        <div>
          <label htmlFor="new-task-summary" className="sr-only">
            Task summary
          </label>
          <textarea
            id="new-task-summary"
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Small summary or notes for this task (optional)..."
            aria-label="Task summary"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label
              htmlFor="new-task-image-input"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
            >
              <ImagePlus className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>{processingImage ? 'Processing image...' : imageDataUrl ? 'Change image' : 'Attach image'}</span>
            </label>
            <input
              ref={fileInputRef}
              id="new-task-image-input"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(e) => void handleImageSelect(e)}
              aria-label="Attach task image"
              className="sr-only"
            />

            {imageDataUrl && (
              <div className="flex items-center gap-2" data-testid="staged-task-image-preview">
                <img
                  src={imageDataUrl}
                  alt={imageName || 'Selected task preview'}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded object-cover border border-slate-200"
                />
                <span className="text-xs text-slate-600 max-w-[160px] truncate">
                  {imageName || 'Attached image'}
                </span>
                <button
                  type="button"
                  onClick={handleRemoveStagedImage}
                  aria-label="Remove attached image"
                  className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-slate-100"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <span className="text-xs text-slate-400">Date & time added automatically</span>
          </div>

          <button
            type="submit"
            disabled={processingImage}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add Task</span>
          </button>
        </div>

        {formError && (
          <div
            role="alert"
            className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2"
          >
            {formError}
          </div>
        )}
      </form>

      {/* Stage Breakdown & View Mode Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
        {taskViewMode === 'list' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChangeStageFilter('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                taskStageFilter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:text-slate-900'
              }`}
            >
              All stages ({tasks.length})
            </button>
            {WORKFLOW_STAGES.map((s) => {
              const active = taskStageFilter === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => onChangeStageFilter(s)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s} ({stageCounts[s]})
                </button>
              );
            })}
          </div>
        ) : (
          <div className="text-xs text-slate-500">
            Drag cards or use stage arrows to move tasks across stages.
          </div>
        )}

        {/* List / Stage Board Toggle */}
        <div
          role="group"
          aria-label="Task view mode"
          className="inline-flex p-1 bg-slate-100 rounded-md self-start sm:self-auto shrink-0"
        >
          <button
            type="button"
            onClick={() => onChangeTaskViewMode('list')}
            aria-pressed={taskViewMode === 'list'}
            data-testid="view-mode-list-btn"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              taskViewMode === 'list'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <List className="w-3.5 h-3.5" aria-hidden="true" />
            <span>List</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTaskViewMode('board')}
            aria-pressed={taskViewMode === 'board'}
            data-testid="view-mode-board-btn"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              taskViewMode === 'board'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Board</span>
          </button>
        </div>
      </div>

      {/* Filters, Search & Sort */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-slate-100">
        <div className="inline-flex p-1 bg-slate-100 rounded-md self-start">
          {(['all', 'open', 'completed', 'selected'] as TaskFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => onChangeTaskFilter(f)}
              className={`px-3 py-1 text-xs font-medium rounded capitalize transition-colors ${
                taskFilter === f
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {f}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onChangeSearchQuery(e.target.value)}
            placeholder="Filter tasks..."
            aria-label="Search tasks"
            className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <select
            value={taskSort}
            onChange={(e) => onChangeTaskSort(e.target.value as TaskSort)}
            aria-label="Sort tasks"
            className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 bg-white"
          >
            <option value="order">Default order</option>
            <option value="priority">Sort by priority</option>
            <option value="title">Sort by title</option>
          </select>
        </div>
      </div>

      {/* Tasks Display: Board View vs Collapsed Header List View */}
      {taskViewMode === 'board' ? (
        tasks.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500">
            No tasks added yet. Enter a task name, optional summary or image above.
          </div>
        ) : (
          <TaskBoard
            tasks={boardTasks}
            selectedTasks={selectedTasks}
            onToggleTaskSelected={onToggleTaskSelected}
            onToggleTaskCompleted={onToggleTaskCompleted}
            onChangeTaskStage={onChangeTaskStage}
            onUpdateTask={onUpdateTask}
            onDeleteTask={onDeleteTask}
          />
        )
      ) : visibleTasks.length === 0 ? (
        <div className="py-8 text-center text-sm text-slate-500">
          {tasks.length === 0
            ? 'No tasks added yet. Enter a task name, optional summary or image above.'
            : 'No tasks match the current filter.'}
        </div>
      ) : (
        <div className="divide-y divide-slate-100" data-testid="task-list">
          {visibleTasks.map((task) => {
            const isSelected = selectedTasks.includes(task.id);
            const isExpanded = expandedTaskIds.includes(task.id);
            const hasBrokenImage = brokenImageTaskIds.includes(task.id);

            return (
              <div
                key={task.id}
                data-testid={`task-row-${task.id}`}
                className={`rounded transition-colors ${isSelected ? 'bg-blue-50/40' : ''}`}
              >
                {/* Collapsed/Always-Visible Task Header */}
                <div className="py-3 px-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => onToggleTaskSelected(task.id)}
                      aria-label={`Select task ${task.title}`}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-600 shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() => toggleExpandTask(task.id)}
                      aria-expanded={isExpanded}
                      data-testid={`task-header-${task.id}`}
                      className="flex items-center gap-1.5 min-w-0 flex-1 text-left group py-0.5 rounded focus-visible:outline-2 focus-visible:outline-blue-600"
                    >
                      {isExpanded ? (
                        <ChevronDown
                          className="w-4 h-4 text-slate-400 group-hover:text-slate-700 shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronRight
                          className="w-4 h-4 text-slate-400 group-hover:text-slate-700 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={`text-sm truncate ${
                          task.completed
                            ? 'line-through text-slate-400'
                            : 'text-slate-900 font-medium group-hover:text-blue-700'
                        }`}
                      >
                        {task.title}
                      </span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0 text-xs text-slate-500 pl-7 sm:pl-0">
                    {task.createdAt && (
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {formatTaskDateTime(task.createdAt)}
                      </span>
                    )}
                    <select
                      value={task.stage}
                      onChange={(e) => onChangeTaskStage(task.id, e.target.value as WorkflowStage)}
                      aria-label={`Stage for ${task.title}`}
                      className="rounded border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 capitalize"
                    >
                      {WORKFLOW_STAGES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <span className="capitalize">{task.priority}</span>
                    <button
                      type="button"
                      onClick={() => onToggleTaskCompleted(task.id)}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700"
                    >
                      {task.completed ? 'Reopen' : 'Complete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTask(task.id)}
                      aria-label={`Delete task ${task.title}`}
                      className="p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Expanded Task Detail: Whole Summary + Attached Image + Timestamp + Inline Edit */}
                {isExpanded && (
                  <div
                    data-testid={`task-details-${task.id}`}
                    className="pl-9 pr-3 pb-4 pt-1 space-y-3"
                  >
                    {editingTaskId === task.id ? (
                      <TaskEditForm
                        task={task}
                        onSave={handleSaveTaskEdit}
                        onCancel={() => setEditingTaskId(null)}
                      />
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="text-xs font-medium text-slate-500">Summary</div>
                            {task.summary ? (
                              <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                                {task.summary}
                              </p>
                            ) : (
                              <p className="text-xs text-slate-400 italic">
                                No summary added for this task.
                              </p>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setEditingTaskId(task.id)}
                            data-testid={`edit-task-btn-${task.id}`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            <Pencil className="w-3 h-3 text-slate-500" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                        </div>

                        {task.imageDataUrl && (
                          <div className="space-y-1.5">
                            <div className="text-xs font-medium text-slate-500">
                              Attached Image{task.imageName ? ` · ${task.imageName}` : ''}
                            </div>
                            {hasBrokenImage ? (
                              <div className="rounded-md border border-slate-200 bg-slate-50 p-4 flex items-center gap-2 text-xs text-slate-500">
                                <ImageIcon className="w-4 h-4 text-slate-400" aria-hidden="true" />
                                <span>{task.imageName || 'Image unavailable'}</span>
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
                                className="max-h-72 w-auto max-w-full rounded-md border border-slate-200 object-contain bg-slate-50"
                              />
                            )}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 pt-1">
                          <span>
                            Added{' '}
                            <span className="font-mono tabular-nums">
                              {formatTaskDateTime(task.createdAt)}
                            </span>
                          </span>
                          {task.updatedAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                Edited{' '}
                                <span className="font-mono tabular-nums">
                                  {formatTaskDateTime(task.updatedAt)}
                                </span>
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>Assigned to {task.assignee}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">Stage: {task.stage}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">Priority: {task.priority}</span>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
