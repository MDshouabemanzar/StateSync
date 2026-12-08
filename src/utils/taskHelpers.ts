import type { TaskItem, WorkflowStage } from '../state/stateTypes.ts';

export const MAX_TASK_IMAGE_DATA_URL_LENGTH = 260_000;
export const MAX_TASK_SUMMARY_LENGTH = 2_000;

const SAFE_IMAGE_DATA_URL_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export function isValidTaskImageDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_TASK_IMAGE_DATA_URL_LENGTH &&
    SAFE_IMAGE_DATA_URL_RE.test(value)
  );
}

export function formatTaskDateTime(isoString?: string): string {
  if (!isoString) return 'No timestamp';
  const parsed = Date.parse(isoString);
  if (Number.isNaN(parsed)) return 'No timestamp';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(parsed));
}

export interface CreateTaskInput {
  nextId: number;
  title: string;
  summary?: string;
  imageDataUrl?: string;
  imageName?: string;
  stage: WorkflowStage;
  priority: TaskItem['priority'];
  assignee: string;
  now?: string;
}

export function createNewTaskItem(input: CreateTaskInput): TaskItem {
  const cleanTitle = input.title.trim().slice(0, 200);
  const cleanSummary =
    typeof input.summary === 'string' && input.summary.trim().length > 0
      ? input.summary.trim().slice(0, MAX_TASK_SUMMARY_LENGTH)
      : undefined;
  const cleanImageDataUrl = isValidTaskImageDataUrl(input.imageDataUrl)
    ? input.imageDataUrl
    : undefined;
  const cleanImageName =
    cleanImageDataUrl && typeof input.imageName === 'string' && input.imageName.trim().length > 0
      ? input.imageName.trim().slice(0, 120)
      : undefined;
  const createdAt =
    input.now && !Number.isNaN(Date.parse(input.now)) ? input.now : new Date().toISOString();

  return {
    id: input.nextId,
    title: cleanTitle,
    ...(cleanSummary ? { summary: cleanSummary } : {}),
    ...(cleanImageDataUrl ? { imageDataUrl: cleanImageDataUrl } : {}),
    ...(cleanImageName ? { imageName: cleanImageName } : {}),
    createdAt,
    completed: false,
    priority: input.priority,
    assignee: input.assignee.trim() || 'Unassigned',
    stage: input.stage,
  };
}

export interface UpdateTaskInput {
  title?: string;
  summary?: string;
  imageDataUrl?: string;
  imageName?: string;
  removeImage?: boolean;
  stage?: WorkflowStage;
  priority?: TaskItem['priority'];
  now?: string;
}

const ORDERED_WORKFLOW_STAGES: readonly WorkflowStage[] = [
  'planning',
  'design',
  'development',
  'review',
  'release',
];

export function updateTaskItem(existing: TaskItem, input: UpdateTaskInput): TaskItem {
  const nextTitle =
    typeof input.title === 'string' && input.title.trim().length > 0
      ? input.title.trim().slice(0, 200)
      : existing.title;

  let nextSummary = existing.summary;
  if (input.summary !== undefined) {
    const trimmedSummary = input.summary.trim().slice(0, MAX_TASK_SUMMARY_LENGTH);
    nextSummary = trimmedSummary.length > 0 ? trimmedSummary : undefined;
  }

  let nextImageDataUrl = existing.imageDataUrl;
  let nextImageName = existing.imageName;
  if (input.removeImage) {
    nextImageDataUrl = undefined;
    nextImageName = undefined;
  } else if (input.imageDataUrl !== undefined) {
    if (isValidTaskImageDataUrl(input.imageDataUrl)) {
      nextImageDataUrl = input.imageDataUrl;
      nextImageName =
        typeof input.imageName === 'string' && input.imageName.trim().length > 0
          ? input.imageName.trim().slice(0, 120)
          : undefined;
    } else if (input.imageDataUrl === '') {
      nextImageDataUrl = undefined;
      nextImageName = undefined;
    }
  }

  const nextStage: WorkflowStage =
    input.stage && ORDERED_WORKFLOW_STAGES.includes(input.stage) ? input.stage : existing.stage;

  const nextPriority: TaskItem['priority'] =
    input.priority === 'low' || input.priority === 'medium' || input.priority === 'high'
      ? input.priority
      : existing.priority;

  const updatedAt =
    input.now && !Number.isNaN(Date.parse(input.now)) ? input.now : new Date().toISOString();

  const updated: TaskItem = {
    id: existing.id,
    title: nextTitle,
    completed: existing.completed,
    priority: nextPriority,
    assignee: existing.assignee,
    stage: nextStage,
    ...(existing.createdAt ? { createdAt: existing.createdAt } : {}),
    updatedAt,
    ...(nextSummary ? { summary: nextSummary } : {}),
    ...(nextImageDataUrl ? { imageDataUrl: nextImageDataUrl } : {}),
    ...(nextImageName ? { imageName: nextImageName } : {}),
  };

  return updated;
}

export function getAdjacentWorkflowStage(
  stage: WorkflowStage,
  direction: 'prev' | 'next'
): WorkflowStage | null {
  const index = ORDERED_WORKFLOW_STAGES.indexOf(stage);
  if (index === -1) return null;
  const nextIndex = direction === 'prev' ? index - 1 : index + 1;
  return ORDERED_WORKFLOW_STAGES[nextIndex] ?? null;
}

export function computeStageColumnStats(
  tasks: TaskItem[],
  stage: WorkflowStage
): { tasks: TaskItem[]; total: number; completed: number; progressLabel: string } {
  const stageTasks = tasks.filter((t) => t.stage === stage);
  const total = stageTasks.length;
  const completed = stageTasks.filter((t) => t.completed).length;
  const progressLabel =
    total === 0 ? '0 tasks' : completed === total ? `All done (${total}/${total})` : `${completed}/${total} done`;

  return {
    tasks: stageTasks,
    total,
    completed,
    progressLabel,
  };
}

export async function compressImageFileToDataUrl(
  file: File
): Promise<{ dataUrl: string; fileName: string }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, WebP, or GIF).');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image file must be smaller than 10 MB.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  // If the original is already a small safe raster image, keep it directly
  if (isValidTaskImageDataUrl(rawDataUrl) && rawDataUrl.length <= 160_000) {
    return { dataUrl: rawDataUrl, fileName: file.name.slice(0, 120) };
  }

  // Otherwise scale and compress on an offscreen canvas so sync payloads stay compact
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
    element.src = rawDataUrl;
  });

  const maxDimension = 960;
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width <= 0 || height <= 0) {
    throw new Error('Selected image has invalid dimensions.');
  }

  if (width > maxDimension || height > maxDimension) {
    const scale = Math.min(maxDimension / width, maxDimension / height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable for image processing.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const qualities = [0.82, 0.68, 0.52];
  for (const quality of qualities) {
    const candidate = canvas.toDataURL('image/jpeg', quality);
    if (isValidTaskImageDataUrl(candidate)) {
      return { dataUrl: candidate, fileName: file.name.slice(0, 120) };
    }
  }

  throw new Error('Image is still too large after compression. Please select a smaller image.');
}
