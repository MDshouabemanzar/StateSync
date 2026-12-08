import { useRef, useState } from 'react';
import { Check, ImagePlus, Trash2, X } from 'lucide-react';
import { WORKFLOW_STAGES } from '../lib/syncLogic';
import {
  compressImageFileToDataUrl,
  type UpdateTaskInput,
} from '../utils/taskHelpers';
import type { TaskItem, WorkflowStage } from '../state/stateTypes';

interface TaskEditFormProps {
  task: TaskItem;
  compact?: boolean;
  onSave: (taskId: number, updates: UpdateTaskInput) => void;
  onCancel: () => void;
}

export function TaskEditForm({ task, compact = false, onSave, onCancel }: TaskEditFormProps) {
  const [title, setTitle] = useState(task.title);
  const [summary, setSummary] = useState(task.summary || '');
  const [stage, setStage] = useState<WorkflowStage>(task.stage);
  const [priority, setPriority] = useState<TaskItem['priority']>(task.priority);
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>(task.imageDataUrl);
  const [imageName, setImageName] = useState<string | undefined>(task.imageName);
  const [removeImage, setRemoveImage] = useState(false);
  const [processingImage, setProcessingImage] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inputId = `edit-task-image-${task.id}`;

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setProcessingImage(true);
    try {
      const processed = await compressImageFileToDataUrl(file);
      setImageDataUrl(processed.dataUrl);
      setImageName(processed.fileName);
      setRemoveImage(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach the selected image.');
    } finally {
      setProcessingImage(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveImage = () => {
    setImageDataUrl(undefined);
    setImageName(undefined);
    setRemoveImage(true);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Task name cannot be empty.');
      return;
    }

    onSave(task.id, {
      title: title.trim(),
      summary,
      stage,
      priority,
      ...(removeImage
        ? { removeImage: true }
        : imageDataUrl !== task.imageDataUrl || imageName !== task.imageName
          ? { imageDataUrl, imageName }
          : {}),
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      data-testid={`edit-task-form-${task.id}`}
      className="rounded-md border border-slate-200 bg-slate-50/70 p-3 space-y-3"
    >
      <div className={compact ? 'space-y-2' : 'flex flex-col sm:flex-row gap-2'}>
        <div className="flex-1 min-w-0">
          <label htmlFor={`edit-task-title-${task.id}`} className="block text-[11px] font-medium text-slate-600 mb-1">
            Task name
          </label>
          <input
            id={`edit-task-title-${task.id}`}
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (error) setError(null);
            }}
            aria-label={`Edit task name for ${task.title}`}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className={compact ? 'grid grid-cols-2 gap-2' : 'flex gap-2'}>
          <div>
            <label htmlFor={`edit-task-stage-${task.id}`} className="block text-[11px] font-medium text-slate-600 mb-1">
              Stage
            </label>
            <select
              id={`edit-task-stage-${task.id}`}
              value={stage}
              onChange={(e) => setStage(e.target.value as WorkflowStage)}
              aria-label={`Edit stage for ${task.title}`}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 capitalize"
            >
              {WORKFLOW_STAGES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={`edit-task-priority-${task.id}`} className="block text-[11px] font-medium text-slate-600 mb-1">
              Priority
            </label>
            <select
              id={`edit-task-priority-${task.id}`}
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskItem['priority'])}
              aria-label={`Edit priority for ${task.title}`}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 capitalize"
            >
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
        </div>
      </div>

      <div>
        <label htmlFor={`edit-task-summary-${task.id}`} className="block text-[11px] font-medium text-slate-600 mb-1">
          Summary
        </label>
        <textarea
          id={`edit-task-summary-${task.id}`}
          rows={compact ? 2 : 3}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Add or update task summary..."
          aria-label={`Edit summary for ${task.title}`}
          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor={inputId}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <ImagePlus className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>
              {processingImage
                ? 'Processing image...'
                : imageDataUrl
                  ? 'Replace image'
                  : 'Attach image'}
            </span>
          </label>
          <input
            ref={fileInputRef}
            id={inputId}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={(e) => void handleImageSelect(e)}
            aria-label={`Replace image for ${task.title}`}
            className="sr-only"
          />

          {imageDataUrl && (
            <button
              type="button"
              onClick={handleRemoveImage}
              data-testid={`remove-edit-image-btn-${task.id}`}
              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 whitespace-nowrap"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>Remove image</span>
            </button>
          )}
        </div>

        {imageDataUrl && (
          <div className="flex items-center gap-2.5" data-testid={`edit-task-image-preview-${task.id}`}>
            <img
              src={imageDataUrl}
              alt={imageName || task.title}
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded object-cover border border-slate-200 bg-white shrink-0"
            />
            <span className="text-xs text-slate-600 truncate">
              {imageName || 'Attached image'}
            </span>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
          {error}
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          data-testid={`cancel-task-edit-btn-${task.id}`}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Cancel</span>
        </button>
        <button
          type="submit"
          disabled={processingImage}
          data-testid={`save-task-edit-btn-${task.id}`}
          className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
        >
          <Check className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Save Changes</span>
        </button>
      </div>
    </form>
  );
}
