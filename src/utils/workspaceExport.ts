import { jsPDF } from 'jspdf';
import {
  WORKFLOW_STAGES,
  buildWorkspaceExportFilename,
  buildWorkspaceExportPayload,
} from '../lib/syncLogic.ts';
import { formatTaskDateTime, isValidTaskImageDataUrl } from './taskHelpers.ts';
import type {
  TaskItem,
  WorkflowStage,
  WorkspaceStateSnapshot,
} from '../state/stateTypes.ts';

export type ExportFormat = 'json' | 'pdf' | 'doc';

const STAGE_LABELS: Record<WorkflowStage, string> = {
  planning: 'Planning',
  design: 'Design',
  development: 'Development',
  review: 'Review',
  release: 'Release',
};

export interface StageTaskReportSection {
  stage: WorkflowStage;
  label: string;
  totalCount: number;
  doneCount: number;
  allDone: boolean;
  statusLabel: string;
  tasks: TaskItem[];
}

export interface WorkspaceStageReport {
  totalTasks: number;
  totalDone: number;
  overallStatusLabel: string;
  stages: StageTaskReportSection[];
}

export function buildWorkspaceReportFilename(
  projectName: string,
  version: number,
  format: ExportFormat
): string {
  const jsonName = buildWorkspaceExportFilename(projectName, version);
  if (format === 'json') return jsonName;
  return jsonName.replace(/\.json$/, `.${format}`);
}

export function buildStageGroupedTaskReport(
  snapshot: WorkspaceStateSnapshot
): WorkspaceStageReport {
  const grouped = new Map<WorkflowStage, TaskItem[]>();
  for (const stage of WORKFLOW_STAGES) {
    grouped.set(stage, []);
  }

  for (const task of snapshot.tasks) {
    const stageKey = WORKFLOW_STAGES.includes(task.stage) ? task.stage : snapshot.workflowStage;
    const bucket = grouped.get(stageKey) || [];
    bucket.push(task);
    grouped.set(stageKey, bucket);
  }

  let totalTasks = 0;
  let totalDone = 0;

  const stages: StageTaskReportSection[] = WORKFLOW_STAGES.map((stage) => {
    const tasks = grouped.get(stage) || [];
    const totalCount = tasks.length;
    const doneCount = tasks.filter((t) => t.completed).length;
    totalTasks += totalCount;
    totalDone += doneCount;

    const allDone = totalCount > 0 && doneCount === totalCount;
    let statusLabel = 'No tasks';
    if (allDone) {
      statusLabel = `All tasks done (${doneCount}/${totalCount})`;
    } else if (totalCount > 0) {
      statusLabel = `${doneCount} of ${totalCount} done`;
    }

    return {
      stage,
      label: STAGE_LABELS[stage],
      totalCount,
      doneCount,
      allDone,
      statusLabel,
      tasks,
    };
  });

  const overallStatusLabel =
    totalTasks === 0
      ? 'No tasks added yet'
      : totalDone === totalTasks
        ? `All tasks done (${totalDone}/${totalTasks})`
        : `${totalDone} of ${totalTasks} tasks done`;

  return {
    totalTasks,
    totalDone,
    overallStatusLabel,
    stages,
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function generateWorkspaceDocHtml(
  snapshot: WorkspaceStateSnapshot,
  activeDevice?: { deviceId: string; deviceName: string }
): string {
  const cleanBundle = buildWorkspaceExportPayload(snapshot, activeDevice);
  const ws = cleanBundle.workspace;
  const report = buildStageGroupedTaskReport(ws);
  const exportedLabel = formatTaskDateTime(cleanBundle.exportedAt);
  const deviceLabel = cleanBundle.exportedFromDevice?.deviceName || ws.sourceDeviceName || 'Web Browser';

  const summaryRows = report.stages
    .map(
      (s) => `
      <tr>
        <td style="padding:6px 10px;border:1px solid #e2e8f0;font-weight:600;">${escapeHtml(s.label)}</td>
        <td style="padding:6px 10px;border:1px solid #e2e8f0;color:${s.allDone ? '#15803d' : '#334155'};">${escapeHtml(s.statusLabel)}</td>
        <td style="padding:6px 10px;border:1px solid #e2e8f0;text-align:right;">${s.doneCount} / ${s.totalCount}</td>
      </tr>`
    )
    .join('');

  const stageSections = report.stages
    .map((section) => {
      const taskBlocks =
        section.tasks.length === 0
          ? `<p style="color:#64748b;font-size:13px;font-style:italic;margin:6px 0 14px;">No tasks recorded in ${escapeHtml(section.label)}.</p>`
          : section.tasks
              .map((task) => {
                const statusBadge = task.completed ? '[Done]' : '[Open]';
                const statusColor = task.completed ? '#15803d' : '#1d4ed8';
                const createdLabel = task.createdAt ? formatTaskDateTime(task.createdAt) : 'Not recorded';
                const summaryHtml = task.summary
                  ? `<p style="margin:6px 0 6px;font-size:13px;color:#334155;white-space:pre-wrap;">${escapeHtml(task.summary)}</p>`
                  : `<p style="margin:4px 0 6px;font-size:12px;color:#94a3b8;font-style:italic;">No summary added.</p>`;
                const imageHtml = isValidTaskImageDataUrl(task.imageDataUrl)
                  ? `<div style="margin:8px 0 4px;">
                      <img src="${task.imageDataUrl}" alt="${escapeHtml(task.imageName || task.title)}" style="max-width:360px;max-height:240px;border:1px solid #cbd5e1;" />
                      ${task.imageName ? `<div style="font-size:11px;color:#64748b;margin-top:2px;">Image: ${escapeHtml(task.imageName)}</div>` : ''}
                    </div>`
                  : '';

                return `
                  <div style="margin:10px 0 14px;padding:10px 12px;border:1px solid #e2e8f0;background:#f8fafc;">
                    <div style="font-size:14px;font-weight:600;color:#0f172a;">
                      <span style="color:${statusColor};">${statusBadge}</span> ${escapeHtml(task.title)}
                    </div>
                    <div style="font-size:12px;color:#64748b;margin-top:3px;">
                      Priority: ${escapeHtml(task.priority)} · Assignee: ${escapeHtml(task.assignee)} · Added: ${escapeHtml(createdLabel)}
                    </div>
                    ${summaryHtml}
                    ${imageHtml}
                  </div>
                `;
              })
              .join('');

      return `
        <section style="margin-top:20px;">
          <h2 style="font-size:16px;color:#0f172a;border-bottom:1px solid #cbd5e1;padding-bottom:4px;margin-bottom:10px;">
            ${escapeHtml(section.label)} — <span style="color:${section.allDone ? '#15803d' : '#475569'};font-weight:500;">${escapeHtml(section.statusLabel)}</span>
          </h2>
          ${taskBlocks}
        </section>
      `;
    })
    .join('');

  const briefHtml = ws.editorContent.trim()
    ? `<section style="margin-top:22px;">
        <h2 style="font-size:16px;color:#0f172a;border-bottom:1px solid #cbd5e1;padding-bottom:4px;">Project Implementation Brief</h2>
        <p style="font-size:13px;color:#334155;white-space:pre-wrap;line-height:1.5;">${escapeHtml(ws.editorContent.trim())}</p>
      </section>`
    : '';

  const notesHtml = ws.notesContent.trim()
    ? `<section style="margin-top:18px;">
        <h2 style="font-size:16px;color:#0f172a;border-bottom:1px solid #cbd5e1;padding-bottom:4px;">Handoff Notes</h2>
        <p style="font-size:13px;color:#334155;white-space:pre-wrap;line-height:1.5;">${escapeHtml(ws.notesContent.trim())}</p>
      </section>`
    : '';

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(ws.projectName)} — StateSync Workspace Report</title>
</head>
<body style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:760px;margin:24px auto;line-height:1.45;">
  <h1 style="font-size:22px;margin:0 0 6px;color:#0f172a;">${escapeHtml(ws.projectName)}</h1>
  <div style="font-size:12px;color:#475569;margin-bottom:16px;">
    Version v${ws.version} · Active Stage: ${escapeHtml(STAGE_LABELS[ws.workflowStage] || ws.workflowStage)} · Overall Progress: ${escapeHtml(report.overallStatusLabel)}<br />
    Exported: ${escapeHtml(exportedLabel)} · Device: ${escapeHtml(deviceLabel)}
  </div>

  <h2 style="font-size:16px;color:#0f172a;border-bottom:1px solid #cbd5e1;padding-bottom:4px;margin-bottom:8px;">Stage Completion Summary</h2>
  <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">
    <thead>
      <tr style="background:#f1f5f9;">
        <th style="padding:6px 10px;border:1px solid #e2e8f0;text-align:left;">Stage</th>
        <th style="padding:6px 10px;border:1px solid #e2e8f0;text-align:left;">Status</th>
        <th style="padding:6px 10px;border:1px solid #e2e8f0;text-align:right;">Tasks Done</th>
      </tr>
    </thead>
    <tbody>
      ${summaryRows}
    </tbody>
  </table>

  ${stageSections}
  ${briefHtml}
  ${notesHtml}
</body>
</html>`;
}

export function generateWorkspacePdfBytes(
  snapshot: WorkspaceStateSnapshot,
  activeDevice?: { deviceId: string; deviceName: string }
): ArrayBuffer {
  const cleanBundle = buildWorkspaceExportPayload(snapshot, activeDevice);
  const ws = cleanBundle.workspace;
  const report = buildStageGroupedTaskReport(ws);
  const exportedLabel = formatTaskDateTime(cleanBundle.exportedAt);
  const deviceLabel = cleanBundle.exportedFromDevice?.deviceName || ws.sourceDeviceName || 'Web Browser';

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const contentWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (neededPt: number) => {
    if (y + neededPt > pageHeight - 48) {
      doc.addPage();
      y = 50;
    }
  };

  const writeWrapped = (
    text: string,
    x: number,
    maxWidth: number,
    fontSize: number,
    lineHeight: number,
    color: [number, number, number] = [51, 65, 85],
    fontStyle: 'normal' | 'bold' | 'italic' = 'normal'
  ) => {
    doc.setFont('helvetica', fontStyle);
    doc.setFontSize(fontSize);
    doc.setTextColor(color[0], color[1], color[2]);
    const lines = doc.splitTextToSize(text, maxWidth) as string[];
    for (const line of lines) {
      ensureSpace(lineHeight + 4);
      doc.text(line, x, y);
      y += lineHeight;
    }
  };

  // Document Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(ws.projectName, contentWidth) as string[];
  for (const line of titleLines) {
    doc.text(line, margin, y);
    y += 24;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Version v${ws.version}  |  Active Stage: ${STAGE_LABELS[ws.workflowStage] || ws.workflowStage}  |  ${report.overallStatusLabel}`,
    margin,
    y
  );
  y += 14;
  doc.text(`Exported: ${exportedLabel}  |  Source Device: ${deviceLabel}`, margin, y);
  y += 12;

  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, pageWidth - margin, y);
  y += 20;

  // Stage Completion Overview Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('Stage Completion Summary', margin, y);
  y += 14;

  for (const section of report.stages) {
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(`${section.label}:`, margin + 6, y);

    doc.setFont('helvetica', 'normal');
    if (section.allDone) {
      doc.setTextColor(21, 128, 61);
    } else {
      doc.setTextColor(71, 85, 105);
    }
    doc.text(section.statusLabel, margin + 100, y);
    y += 15;
  }

  y += 10;

  // Stage-by-Stage Task Sections
  for (const section of report.stages) {
    ensureSpace(44);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, pageWidth - margin, y);
    y += 16;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(`${section.label}`, margin, y);

    const stageNameW = doc.getTextWidth(`${section.label}  `);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    if (section.allDone) {
      doc.setTextColor(21, 128, 61);
    } else {
      doc.setTextColor(100, 116, 139);
    }
    doc.text(`— ${section.statusLabel}`, margin + stageNameW, y);
    y += 18;

    if (section.tasks.length === 0) {
      writeWrapped(
        `No tasks recorded in ${section.label}.`,
        margin + 8,
        contentWidth - 8,
        10,
        14,
        [148, 163, 184],
        'italic'
      );
      y += 8;
      continue;
    }

    for (const task of section.tasks) {
      ensureSpace(42);
      const statusTag = task.completed ? '[DONE]' : '[OPEN]';
      const statusColor: [number, number, number] = task.completed ? [21, 128, 61] : [37, 99, 235];

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(statusColor[0], statusColor[1], statusColor[2]);
      doc.text(statusTag, margin + 6, y);

      const tagWidth = doc.getTextWidth(`${statusTag}  `);
      writeWrapped(
        task.title,
        margin + 6 + tagWidth,
        contentWidth - 12 - tagWidth,
        10.5,
        14,
        [15, 23, 42],
        'bold'
      );

      const createdText = task.createdAt ? formatTaskDateTime(task.createdAt) : 'Not recorded';
      writeWrapped(
        `Priority: ${task.priority}  |  Assignee: ${task.assignee}  |  Added: ${createdText}`,
        margin + 14,
        contentWidth - 16,
        8.5,
        12,
        [100, 116, 139],
        'normal'
      );

      if (task.summary) {
        writeWrapped(
          task.summary,
          margin + 14,
          contentWidth - 16,
          9.5,
          13,
          [51, 65, 85],
          'normal'
        );
      }

      if (isValidTaskImageDataUrl(task.imageDataUrl)) {
        try {
          const props = doc.getImageProperties(task.imageDataUrl);
          const format = props.fileType === 'PNG' ? 'PNG' : 'JPEG';
          const maxImgW = 220;
          const maxImgH = 140;
          const ratio =
            props.width > 0 && props.height > 0
              ? Math.min(maxImgW / props.width, maxImgH / props.height, 1)
              : 1;
          const drawW = Math.max(36, Math.round((props.width || 120) * ratio));
          const drawH = Math.max(24, Math.round((props.height || 80) * ratio));

          ensureSpace(drawH + 18);
          y += 3;
          doc.addImage(task.imageDataUrl, format, margin + 14, y, drawW, drawH);
          y += drawH + 6;

          if (task.imageName) {
            writeWrapped(
              `Image: ${task.imageName}`,
              margin + 14,
              contentWidth - 16,
              8,
              11,
              [100, 116, 139],
              'italic'
            );
          }
        } catch {
          writeWrapped(
            `[Attached image: ${task.imageName || 'image'}]`,
            margin + 14,
            contentWidth - 16,
            8.5,
            12,
            [100, 116, 139],
            'italic'
          );
        }
      }

      y += 8;
    }
  }

  if (ws.editorContent.trim()) {
    ensureSpace(40);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, pageWidth - margin, y);
    y += 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('Project Implementation Brief', margin, y);
    y += 16;
    writeWrapped(ws.editorContent.trim(), margin, contentWidth, 10, 14, [51, 65, 85], 'normal');
    y += 10;
  }

  if (ws.notesContent.trim()) {
    ensureSpace(40);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, pageWidth - margin, y);
    y += 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('Handoff Notes', margin, y);
    y += 16;
    writeWrapped(ws.notesContent.trim(), margin, contentWidth, 10, 14, [51, 65, 85], 'normal');
  }

  // Page numbers in footer
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `StateSync Web  |  ${ws.projectName} (v${ws.version})`,
      margin,
      pageHeight - 24
    );
    doc.text(`Page ${p} of ${pageCount}`, pageWidth - margin - 52, pageHeight - 24);
  }

  return doc.output('arraybuffer');
}
