'use client';

import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useAuth, useApi } from '@/lib/auth-context';
import { API_BASE } from '@/lib/api';
import { hasPermission } from '@/lib/permissions';
import { ArrowUpRight, CalendarClock, CheckCircle2, ClipboardList, Plus, Search, Users } from 'lucide-react';
import { formatDate, formatDateTime } from '@/lib/date-format';

interface Task {
  id: string;
  title: string;
  description: string;
  instructions?: string;
  status: string;
  priority: string;
  start_date?: string;
  due_date?: string;
  assignee_name?: string;
  attachment_count?: number;
  assignment_count?: number;
  completed_count?: number;
  in_progress_count?: number;
  pending_count?: number;
  progress?: number;
  my_assignment?: {
    task_id: string;
    user_id: string;
    status: string;
    completion_status?: string | null;
    review_status?: string | null;
    assigned_at?: string | null;
    submitted_at?: string | null;
    completed_at?: string | null;
  } | null;
}

interface TaskAssignment {
  task_id: string;
  user_id: string;
  status: string;
  completion_status?: string | null;
  review_status?: string | null;
  submission_notes?: string | null;
  review_feedback?: string | null;
  assigned_at?: string | null;
  submitted_at?: string | null;
  completed_at?: string | null;
  reviewed_at?: string | null;
  first_name: string;
  last_name: string;
  intern_id?: string;
  email?: string;
}

interface InternOption {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string;
  email?: string;
  intern_id?: string;
  team_id?: string;
}

interface TeamOption {
  id: string;
  name: string;
}

interface AttachmentPayload {
  name: string;
  type: 'DOCUMENT' | 'VIDEO';
  mimeType: string;
  size: number;
  content: string;
}

interface TaskAttachment {
  id: string;
  attachment_type: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  created_at: string;
}

type PreviewKind = 'document' | 'video' | 'text' | 'unsupported';

interface PreviewState {
  taskId: string;
  attachment: TaskAttachment;
  kind: PreviewKind;
  previewUrl?: string;
  previewText?: string;
}

export default function TasksPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const apiClient = useApi();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [selectedInternIds, setSelectedInternIds] = useState<string[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [selectedAttachments, setSelectedAttachments] = useState<AttachmentPayload[]>([]);
  const [internOptions, setInternOptions] = useState<InternOption[]>([]);
  const [teamOptions, setTeamOptions] = useState<TeamOption[]>([]);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [taskAttachments, setTaskAttachments] = useState<Record<string, TaskAttachment[]>>({});
  const [taskAssignments, setTaskAssignments] = useState<Record<string, TaskAssignment[]>>({});
  const [submissionDrafts, setSubmissionDrafts] = useState<Record<string, { notes: string; attachments: AttachmentPayload[] }>>({});
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [isCreating, setIsCreating] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [taskSearch, setTaskSearch] = useState('');
  const [taskFilter, setTaskFilter] = useState('ALL');
  const normalizedRole = user?.role?.toUpperCase() || '';
  const isIntern = normalizedRole === 'INTERN';
  const hasTaskManagementRole = ['TEAM_LEAD', 'MANAGER', 'PRIMARY_ADMIN', 'DIRECTOR', 'SUPER_ADMIN'].includes(normalizedRole);
  const canCreateTasks = hasTaskManagementRole
    || ['CREATE_TASK', 'ASSIGN_TASK', 'MANAGE_TASKS'].some((permission) => hasPermission(user, permission));
  const canUpdateTasks = hasTaskManagementRole
    || ['UPDATE_TASK', 'MANAGE_TASKS'].some((permission) => hasPermission(user, permission));
  const canRemoveAttachments = hasTaskManagementRole
    || ['UPDATE_TASK', 'DELETE_TASK', 'MANAGE_TASKS'].some((permission) => hasPermission(user, permission));

  const load = () => apiClient.get<Task[]>(`/${params.domain}/tasks`).then(setTasks).catch(() => {});

  useEffect(() => {
    load();
    apiClient.get<InternOption[]>(`/${params.domain}/interns`).then(setInternOptions).catch(() => {});
    apiClient.get<TeamOption[]>(`/${params.domain}/teams`).then(setTeamOptions).catch(() => {});
  }, []);

  useEffect(() => {
    return () => {
      if (preview?.previewUrl) {
        URL.revokeObjectURL(preview.previewUrl);
      }
    };
  }, [preview?.previewUrl]);

  const submitTask = async (id: string) => {
    const draft = submissionDrafts[id] || { notes: 'Submitted via dashboard', attachments: [] };
    await apiClient.patch(`/${params.domain}/tasks/${id}/submit`, {
      notes: draft.notes || 'Submitted via dashboard',
      attachments: draft.attachments,
    });
    setSubmissionDrafts((current) => ({ ...current, [id]: { notes: '', attachments: [] } }));
    load();
  };

  const reviewAssignment = async (taskId: string, userId: string, decision: 'APPROVED' | 'CHANGES_REQUIRED' | 'REJECTED', feedback: string) => {
    await apiClient.patch(`/${params.domain}/tasks/${taskId}/assignees/${userId}/review`, {
      decision,
      feedback,
    });
    await loadTaskAssignments(taskId);
    await load();
  };

  const handleFileSelection = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    const attachments = await Promise.all(
      files.map((file) => {
        return new Promise<AttachmentPayload>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = reader.result;
            if (typeof result !== 'string') {
              reject(new Error('Unable to read selected file.'));
              return;
            }
            const extension = `.${file.name.split('.').pop()?.toLowerCase() || ''}`;
            const isVideo = ['.mp4', '.mov', '.avi', '.webm', '.mkv', '.mpeg', '.mpg'].includes(extension);
            resolve({
              name: file.name,
              type: isVideo ? 'VIDEO' : 'DOCUMENT',
              mimeType: file.type || 'application/octet-stream',
              size: file.size,
              content: result.split(',')[1] || '',
            });
          };
          reader.onerror = () => reject(new Error('Unable to read selected file.'));
          reader.readAsDataURL(file);
        });
      })
    );

    setSelectedAttachments((current) => [...current, ...attachments]);
    event.target.value = '';
  };

  const removeAttachmentFromSelection = (index: number) => {
    setSelectedAttachments((current) => current.filter((_, currentIndex) => currentIndex !== index));
  };

  const handleCreateTask = async (event: FormEvent) => {
    event.preventDefault();
    setIsCreating(true);
    setFormError('');
    setFormSuccess('');

    try {
      const selectedInternUserIds = selectedInternIds.filter(Boolean);
      const teamInternUserIds = selectedTeamId
        ? internOptions.filter((intern) => intern.team_id === selectedTeamId).map((intern) => intern.user_id)
        : [];
      const assignees = Array.from(new Set([...selectedInternUserIds, ...teamInternUserIds]));

      if (!title.trim() || assignees.length === 0) {
        setFormError('Title and at least one assignee are required.');
        setIsCreating(false);
        return;
      }

      await apiClient.post(`/${params.domain}/tasks`, {
        title: title.trim(),
        description: description.trim(),
        instructions: instructions.trim(),
        assignedTo: assignees,
        teamId: selectedTeamId || undefined,
        priority,
        startDate: startDate || undefined,
        dueDate: dueDate || undefined,
        attachments: selectedAttachments,
      });

      setFormSuccess('Task created successfully.');
      setTitle('');
      setDescription('');
      setInstructions('');
      setSelectedInternIds([]);
      setSelectedTeamId('');
      setPriority('MEDIUM');
      setStartDate('');
      setDueDate('');
      setSelectedAttachments([]);
      load();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Unable to create task.');
    } finally {
      setIsCreating(false);
    }
  };

  const loadTaskAttachments = async (taskId: string) => {
    if (taskAttachments[taskId]) {
      return;
    }
    const attachments = await apiClient.get<TaskAttachment[]>(`/${params.domain}/tasks/${taskId}/attachments`);
    setTaskAttachments((current) => ({ ...current, [taskId]: attachments }));
  };

  const loadTaskAssignments = async (taskId: string) => {
    const assignments = await apiClient.get<TaskAssignment[]>(`/${params.domain}/tasks/${taskId}/assignees`);
    setTaskAssignments((current) => ({ ...current, [taskId]: assignments }));
    return assignments;
  };

  const toggleTaskDetails = async (taskId: string) => {
    if (expandedTaskId === taskId) {
      setExpandedTaskId(null);
      setPreview(null);
      setPreviewZoom(1);
      return;
    }
    setExpandedTaskId(taskId);
    await Promise.all([loadTaskAttachments(taskId), loadTaskAssignments(taskId)]);
  };

  const getAttachmentKind = (attachment: TaskAttachment): PreviewKind => {
    const extension = `.${(attachment.file_name.split('.').pop() || '').toLowerCase()}`;
    const videoExtensions = ['.mp4', '.mov', '.avi', '.webm', '.mkv', '.mpeg', '.mpg'];
    const textExtensions = ['.txt', '.md', '.json', '.csv'];
    if (videoExtensions.includes(extension) || attachment.mime_type.includes('video/')) {
      return 'video';
    }
    if (textExtensions.includes(extension) || attachment.mime_type.startsWith('text/')) {
      return 'text';
    }
    if (attachment.mime_type.includes('pdf') || extension === '.pdf') {
      return 'document';
    }
    return 'unsupported';
  };

  const openAttachment = async (taskId: string, attachment: TaskAttachment) => {
    try {
      setPreviewZoom(1);
      const response = await fetch(`${API_BASE}/${params.domain}/tasks/${taskId}/attachments/${attachment.id}/file`, {
        headers: {
          Authorization: `Bearer ${token}` || '',
        },
      });
      if (!response.ok) {
        throw new Error('Unable to load attachment.');
      }

      const kind = getAttachmentKind(attachment);
      if (kind === 'video') {
        const blob = await response.blob();
        const previewUrl = URL.createObjectURL(blob);
        setPreview({ taskId, attachment, kind, previewUrl });
        return;
      }

      if (kind === 'text') {
        const text = await response.text();
        setPreview({ taskId, attachment, kind, previewText: text });
        return;
      }

      const blob = await response.blob();
      const previewUrl = URL.createObjectURL(blob);
      setPreview({ taskId, attachment, kind: kind === 'document' ? 'document' : 'unsupported', previewUrl });
    } catch {
      setPreview({ taskId, attachment, kind: 'unsupported' });
    }
  };

  const downloadAttachment = async (taskId: string, attachment: TaskAttachment) => {
    const response = await fetch(`${API_BASE}/${params.domain}/tasks/${taskId}/attachments/${attachment.id}/file`, {
      headers: {
        Authorization: `Bearer ${token}` || '',
      },
    });
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = attachment.file_name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const addMoreAttachments = async (taskId: string, event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) {
      return;
    }

    const attachments = await Promise.all(
      files.map((file) => {
        return new Promise<AttachmentPayload>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = reader.result;
            if (typeof result !== 'string') {
              reject(new Error('Unable to read selected file.'));
              return;
            }
            const extension = `.${file.name.split('.').pop()?.toLowerCase() || ''}`;
            const isVideo = ['.mp4', '.mov', '.avi', '.webm', '.mkv', '.mpeg', '.mpg'].includes(extension);
            resolve({
              name: file.name,
              type: isVideo ? 'VIDEO' : 'DOCUMENT',
              mimeType: file.type || 'application/octet-stream',
              size: file.size,
              content: result.split(',')[1] || '',
            });
          };
          reader.onerror = () => reject(new Error('Unable to read selected file.'));
          reader.readAsDataURL(file);
        });
      })
    );

    await apiClient.post(`/${params.domain}/tasks/${taskId}/attachments`, {
      attachments,
    });
    const refreshed = await apiClient.get<TaskAttachment[]>(`/${params.domain}/tasks/${taskId}/attachments`);
    setTaskAttachments((current) => ({ ...current, [taskId]: refreshed }));
    event.target.value = '';
  };

  const removeExistingAttachment = async (taskId: string, attachmentId: string) => {
    await apiClient.delete(`/${params.domain}/tasks/${taskId}/attachments/${attachmentId}`);
    const refreshed = await apiClient.get<TaskAttachment[]>(`/${params.domain}/tasks/${taskId}/attachments`);
    setTaskAttachments((current) => ({ ...current, [taskId]: refreshed }));
  };

  const getAttachmentIcon = (attachment: TaskAttachment) => {
    const extension = `.${(attachment.file_name.split('.').pop() || '').toLowerCase()}`;
    if (getAttachmentKind(attachment) === 'video') {
      return '🎥';
    }
    if (extension === '.pdf') return '📄';
    if (extension === '.xlsx' || extension === '.xls') return '📊';
    if (extension === '.pptx' || extension === '.ppt') return '📑';
    if (extension === '.txt') return '📝';
    if (extension === '.zip') return '🗜️';
    return '📄';
  };

  const statusColor: Record<string, string> = {
    PENDING: 'bg-yellow-100 text-yellow-700',
    IN_PROGRESS: 'bg-blue-100 text-blue-700',
    SUBMITTED: 'bg-purple-100 text-purple-700',
    COMPLETED: 'bg-green-100 text-green-700',
    UNDER_REVIEW: 'bg-violet-100 text-violet-700',
    CHANGES_REQUIRED: 'bg-orange-100 text-orange-700',
    ASSIGNED: 'bg-slate-100 text-slate-700',
    NOT_STARTED: 'bg-amber-100 text-amber-700',
    REJECTED: 'bg-red-100 text-red-700',
    OVERDUE: 'bg-red-100 text-red-700',
  };

  const getTaskStatus = (task: Task) => isIntern ? task.my_assignment?.status || task.status : task.status;
  const internTaskCounts = {
    open: tasks.filter((task) => !['COMPLETED', 'APPROVED'].includes(getTaskStatus(task))).length,
    inProgress: tasks.filter((task) => ['IN_PROGRESS', 'RESUBMITTED', 'CHANGES_REQUIRED'].includes(getTaskStatus(task))).length,
    submitted: tasks.filter((task) => ['SUBMITTED', 'UNDER_REVIEW'].includes(getTaskStatus(task))).length,
    completed: tasks.filter((task) => ['COMPLETED', 'APPROVED'].includes(getTaskStatus(task))).length,
  };
  const visibleTasks = tasks.filter((task) => {
    const status = getTaskStatus(task);
    const matchesFilter = taskFilter === 'ALL'
      || taskFilter === 'OPEN' && !['COMPLETED', 'APPROVED'].includes(status)
      || taskFilter === 'IN_PROGRESS' && ['IN_PROGRESS', 'RESUBMITTED', 'CHANGES_REQUIRED'].includes(status)
      || taskFilter === 'SUBMITTED' && ['SUBMITTED', 'UNDER_REVIEW'].includes(status)
      || taskFilter === 'COMPLETED' && ['COMPLETED', 'APPROVED'].includes(status);
    return matchesFilter && `${task.title} ${task.description || ''}`.toLowerCase().includes(taskSearch.trim().toLowerCase());
  });

  const formatAssignmentStatus = (status?: string | null) => {
    if (!status) return 'Not started';
    return status.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  };

  const addTaskSubmissionFile = async (taskId: string, event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    const attachments = await Promise.all(
      files.map((file) => {
        return new Promise<AttachmentPayload>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = reader.result;
            if (typeof result !== 'string') {
              reject(new Error('Unable to read submission file.'));
              return;
            }
            const extension = `.${file.name.split('.').pop()?.toLowerCase() || ''}`;
            const isVideo = ['.mp4', '.mov', '.avi', '.webm', '.mkv', '.mpeg', '.mpg'].includes(extension);
            resolve({
              name: file.name,
              type: isVideo ? 'VIDEO' : 'DOCUMENT',
              mimeType: file.type || 'application/octet-stream',
              size: file.size,
              content: result.split(',')[1] || '',
            });
          };
          reader.onerror = () => reject(new Error('Unable to read submission file.'));
          reader.readAsDataURL(file);
        });
      })
    );

    setSubmissionDrafts((current) => ({
      ...current,
      [taskId]: {
        notes: current[taskId]?.notes || '',
        attachments: [...(current[taskId]?.attachments || []), ...attachments],
      },
    }));
    event.target.value = '';
  };

  return (
    <DashboardLayout domain={params.domain}>
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><p className="text-sm font-semibold uppercase tracking-[0.18em] text-cyan-700">{isIntern ? 'Intern workspace' : 'Work coordination'}</p><h2 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">{isIntern ? 'My tasks' : 'Tasks'}</h2><p className="mt-2 text-sm text-slate-500">{isIntern ? 'Review your assignments, follow due dates, and submit completed work.' : 'Plan assignments, share resources, and track progress from one focused workspace.'}</p></div>
        <div className="flex items-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm font-semibold text-cyan-800"><ClipboardList className="h-5 w-5" />{tasks.length} {isIntern ? 'assignments' : 'total tasks'}</div>
      </div>

      {isIntern ? (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: 'Open', value: internTaskCounts.open, tone: 'border-l-cyan-500', iconTone: 'bg-cyan-50 text-cyan-700', icon: <ClipboardList className="h-5 w-5" /> },
            { label: 'In progress', value: internTaskCounts.inProgress, tone: 'border-l-blue-500', iconTone: 'bg-blue-50 text-blue-700', icon: <CalendarClock className="h-5 w-5" /> },
            { label: 'Awaiting review', value: internTaskCounts.submitted, tone: 'border-l-violet-500', iconTone: 'bg-violet-50 text-violet-700', icon: <Users className="h-5 w-5" /> },
            { label: 'Completed', value: internTaskCounts.completed, tone: 'border-l-emerald-500', iconTone: 'bg-emerald-50 text-emerald-700', icon: <CheckCircle2 className="h-5 w-5" /> },
          ].map((metric) => <div key={metric.label} className={`card flex items-center gap-4 border-l-4 ${metric.tone} p-4`}><div className={`rounded-xl p-3 ${metric.iconTone}`}>{metric.icon}</div><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{metric.label}</p><p className="mt-1 text-2xl font-bold text-slate-900">{metric.value}</p></div></div>)}
        </div>
      ) : (
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="card flex items-center gap-4 border-l-4 border-l-cyan-500 p-4"><div className="rounded-xl bg-cyan-50 p-3 text-cyan-600"><ClipboardList className="h-5 w-5" /></div><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">All tasks</p><p className="text-2xl font-bold text-slate-900">{tasks.length}</p></div></div>
        <div className="card flex items-center gap-4 border-l-4 border-l-emerald-500 p-4"><div className="rounded-xl bg-emerald-50 p-3 text-emerald-600"><CheckCircle2 className="h-5 w-5" /></div><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Completed</p><p className="text-2xl font-bold text-slate-900">{tasks.filter((task) => task.status === 'COMPLETED').length}</p></div></div>
        <div className="card flex items-center gap-4 border-l-4 border-l-violet-500 p-4"><div className="rounded-xl bg-violet-50 p-3 text-violet-600"><Users className="h-5 w-5" /></div><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Assignments</p><p className="text-2xl font-bold text-slate-900">{tasks.reduce((total, task) => total + (task.assignment_count || 0), 0)}</p></div></div>
        </div>
      )}
      {canCreateTasks && (
        <form onSubmit={handleCreateTask} className="card mb-6 space-y-5 border-t-4 border-t-cyan-500">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3"><div className="rounded-xl bg-cyan-50 p-2.5 text-cyan-600"><Plus className="h-5 w-5" /></div><div><h3 className="text-lg font-semibold text-slate-900">Create new task</h3><p className="text-sm text-slate-500">Assign work with instructions and shared resources.</p></div></div>
            <CalendarClock className="hidden h-5 w-5 text-slate-400 sm:block" />
          </div>

          {formError && <p className="text-sm text-red-600">{formError}</p>}
          {formSuccess && <p className="text-sm text-green-600">{formSuccess}</p>}

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="block text-sm font-medium mb-1">Title</label>
                <input value={title} onChange={(e) => setTitle(e.target.value)} className="input-field" placeholder="Task title" required />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Priority</label>
                <select value={priority} onChange={(e) => setPriority(e.target.value)} className="input-field">
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="block text-sm font-medium mb-1">Start date</label>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="input-field" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Due date</label>
                <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="input-field" />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="block text-sm font-medium mb-1">Assignee(s)</label>
              <select
                multiple
                value={selectedInternIds}
                onChange={(e) => setSelectedInternIds(Array.from(e.target.selectedOptions, (option) => option.value))}
                className="input-field min-h-[120px]"
              >
                {internOptions.map((intern) => (
                  <option key={intern.user_id} value={intern.user_id}>
                    {intern.first_name} {intern.last_name} {intern.intern_id ? `(${intern.intern_id})` : ''}
                  </option>
                ))}
              </select>
              <p className="text-xs text-gray-500 mt-1">Hold Ctrl/Cmd to select multiple interns.</p>
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Intern Group (optional)</label>
              <select value={selectedTeamId} onChange={(e) => setSelectedTeamId(e.target.value)} className="input-field">
                <option value="">No group selected</option>
                {teamOptions.map((team) => (
                  <option key={team.id} value={team.id}>{team.name}</option>
                ))}
              </select>
              <p className="text-xs text-gray-500 mt-1">Assign to every intern in the selected group.</p>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium mb-1">Description</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} className="input-field" rows={3} placeholder="Describe the task" />
          </div>

          <div>
            <label className="block text-sm font-medium mb-1">Instructions</label>
            <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} className="input-field" rows={3} placeholder="Helpful guidance, steps, or expectations" />
          </div>

          <div>
            <label className="block text-sm font-medium mb-1">Attachments (optional)</label>
            <input type="file" multiple onChange={handleFileSelection} className="input-field" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.mp4,.mov,.avi,.webm,.mkv,.mpeg,.mpg" />
            {selectedAttachments.length > 0 && (
              <div className="mt-3 space-y-2">
                {selectedAttachments.map((attachment, index) => (
                  <div key={`${attachment.name}-${index}`} className="flex items-center justify-between rounded border px-3 py-2 text-sm">
                    <span>{attachment.name} ({attachment.type.toLowerCase()})</span>
                    <button type="button" onClick={() => removeAttachmentFromSelection(index)} className="text-red-600">Remove</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button type="submit" disabled={isCreating} className="btn-primary px-4 py-2">
            {isCreating ? 'Creating...' : 'Create Task'}
          </button>
        </form>
      )}

      {isIntern && (
        <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter tasks">
            {[
              ['ALL', 'All'],
              ['OPEN', 'Open'],
              ['IN_PROGRESS', 'In progress'],
              ['SUBMITTED', 'In review'],
              ['COMPLETED', 'Completed'],
            ].map(([value, label]) => <button key={value} type="button" onClick={() => setTaskFilter(value)} className={`rounded-xl px-3 py-2 text-sm font-semibold transition ${taskFilter === value ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{label}</button>)}
          </div>
          <label className="relative block w-full sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input-field py-2 pl-9" value={taskSearch} onChange={(event) => setTaskSearch(event.target.value)} placeholder="Search your tasks" aria-label="Search tasks" />
          </label>
        </div>
      )}

      <div className="space-y-4">
        {visibleTasks.map((task) => {
          const currentStatus = getTaskStatus(task);
          const dueDate = task.due_date ? new Date(task.due_date) : null;
          const isOverdue = !!dueDate && !Number.isNaN(dueDate.getTime()) && dueDate.getTime() < new Date().setHours(0, 0, 0, 0) && !['COMPLETED', 'APPROVED'].includes(currentStatus);
          return (
          <div key={task.id} className={`card space-y-4 ${isIntern ? 'border-slate-200' : 'border-l-4 border-l-cyan-500'}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-slate-900">{task.title}</h3>
                <p className="mt-1 text-sm text-slate-600">{task.description}</p>
                {task.instructions && <p className="text-sm text-gray-700 mt-2">Instructions: {task.instructions}</p>}
                {!isIntern && task.assignee_name && (
                  <p className="text-xs text-gray-400 mt-1">Assigned to: {task.assignee_name}</p>
                )}
                {isIntern ? (
                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    <span className={`rounded-full px-2.5 py-1 font-semibold ${isOverdue ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>{isOverdue ? `Overdue · ${formatDate(dueDate)}` : `Due ${formatDate(dueDate, 'date not set')}`}</span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-600">{task.priority || 'MEDIUM'} priority</span>
                    {!!task.attachment_count && <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-600">{task.attachment_count} resource{task.attachment_count === 1 ? '' : 's'}</span>}
                  </div>
                ) : <p className="text-xs text-gray-500 mt-2">Priority: {task.priority || 'MEDIUM'} • Start: {formatDate(task.start_date)} • Due: {formatDate(task.due_date)} • Attachments: {task.attachment_count || 0}</p>}
              </div>
              <div className="flex items-center gap-3">
                <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${statusColor[currentStatus] || 'bg-gray-100'}`}>
                  {formatAssignmentStatus(currentStatus)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs text-gray-500">
              {typeof task.assignment_count === 'number' && <span>{task.assignment_count} assignees</span>}
              {typeof task.completed_count === 'number' && <span>{task.completed_count} completed</span>}
              {typeof task.progress === 'number' && <span>{task.progress}% complete</span>}
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => toggleTaskDetails(task.id)} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">
                {expandedTaskId === task.id ? 'Hide details' : 'View details'}
              </button>
            </div>

            {expandedTaskId === task.id && (
              <div className="rounded border border-gray-200 p-4 space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-medium">Task resources</h4>
                    {(canCreateTasks || canUpdateTasks) && (
                      <label className="text-sm text-blue-600 cursor-pointer">
                        Add attachments
                        <input type="file" multiple className="hidden" onChange={(event) => addMoreAttachments(task.id, event)} accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.mp4,.mov,.avi,.webm,.mkv,.mpeg,.mpg" />
                      </label>
                    )}
                  </div>

                  {(taskAttachments[task.id] || []).length === 0 ? (
                    <p className="text-sm text-gray-500">No attachments yet.</p>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {(taskAttachments[task.id] || []).map((attachment) => {
                        const kind = getAttachmentKind(attachment);
                        return (
                          <div key={attachment.id} className="rounded border border-gray-200 p-3 bg-gray-50">
                            <div className="flex items-center justify-between">
                              <div className="text-3xl">{getAttachmentIcon(attachment)}</div>
                              <span className="rounded-full bg-white px-2 py-1 text-[11px] font-medium text-gray-600">
                                {kind === 'video' ? 'Video' : 'Document'}
                              </span>
                            </div>
                            <p className="mt-3 font-medium text-sm">{attachment.file_name}</p>
                            <p className="mt-1 text-xs text-gray-500">{attachment.attachment_type.toLowerCase()} • {(attachment.file_size_bytes / (1024 * 1024)).toFixed(2)} MB</p>
                            <div className="mt-4 flex flex-wrap gap-2">
                              <button type="button" onClick={() => openAttachment(task.id, attachment)} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white">
                                {kind === 'video' ? 'Play' : 'View'}
                              </button>
                              <button type="button" onClick={() => downloadAttachment(task.id, attachment)} className="rounded border border-gray-300 px-3 py-1.5 text-sm text-gray-700">
                                Download
                              </button>
                              {canRemoveAttachments && (
                                <button type="button" onClick={() => removeExistingAttachment(task.id, attachment.id)} className="rounded border border-red-300 px-3 py-1.5 text-sm text-red-600">
                                  Remove
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <h4 className="font-medium">Assignment progress</h4>
                  {(taskAssignments[task.id] || []).length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="min-w-full text-sm">
                        <thead>
                          <tr className="border-b text-left text-gray-600">
                            <th className="py-2 pr-4">Intern</th>
                            <th className="py-2 pr-4">Status</th>
                            <th className="py-2 pr-4">Submitted</th>
                            <th className="py-2 pr-4">Completion</th>
                            <th className="py-2 pr-4">Review</th>
                            {canUpdateTasks && <th className="py-2">Action</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {(taskAssignments[task.id] || []).map((assignment) => (
                            <tr key={`${task.id}-${assignment.user_id}`} className="border-b align-top">
                              <td className="py-3 pr-4">
                                <div className="font-medium">{assignment.first_name} {assignment.last_name}</div>
                                <div className="text-xs text-gray-500">{assignment.intern_id || assignment.email || 'Intern'}</div>
                              </td>
                              <td className="py-3 pr-4">
                                <span className={`inline-flex rounded px-2 py-1 text-[11px] font-medium ${statusColor[assignment.status] || 'bg-gray-100 text-gray-700'}`}>
                                  {formatAssignmentStatus(assignment.status)}
                                </span>
                              </td>
                              <td className="py-3 pr-4 text-gray-600">
                                {formatDateTime(assignment.submitted_at)}
                              </td>
                              <td className="py-3 pr-4 text-gray-600">
                                {assignment.completion_status ? formatAssignmentStatus(assignment.completion_status) : 'Not completed'}
                              </td>
                              <td className="py-3 pr-4 text-gray-600">
                                {assignment.review_status ? formatAssignmentStatus(assignment.review_status) : 'Pending'}
                              </td>
                              {canUpdateTasks && (
                                <td className="py-3">
                                  {assignment.user_id !== user?.id && (
                                    <div className="flex flex-wrap gap-2">
                                      <button type="button" onClick={() => reviewAssignment(task.id, assignment.user_id, 'APPROVED', 'Approved by team lead')} className="rounded bg-green-600 px-2 py-1 text-xs text-white">Approve</button>
                                      <button type="button" onClick={() => reviewAssignment(task.id, assignment.user_id, 'CHANGES_REQUIRED', 'Please revise the submission')} className="rounded bg-orange-500 px-2 py-1 text-xs text-white">Needs changes</button>
                                      <button type="button" onClick={() => reviewAssignment(task.id, assignment.user_id, 'REJECTED', 'Rejected by team lead')} className="rounded bg-red-600 px-2 py-1 text-xs text-white">Reject</button>
                                    </div>
                                  )}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500">No assignee details loaded yet.</p>
                  )}
                </div>

                {isIntern && task.my_assignment && (
                  <div className="space-y-3 rounded border border-blue-200 bg-blue-50 p-3">
                    <h4 className="font-medium text-blue-900">Submit your work</h4>
                    <textarea
                      value={submissionDrafts[task.id]?.notes || ''}
                      onChange={(e) => setSubmissionDrafts((current) => ({
                        ...current,
                        [task.id]: { notes: e.target.value, attachments: current[task.id]?.attachments || [] },
                      }))}
                      rows={3}
                      className="w-full rounded border border-blue-200 px-3 py-2"
                      placeholder="Add comments, summary, or notes for your submission"
                    />
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="cursor-pointer rounded bg-blue-600 px-3 py-2 text-sm text-white">
                        Add files
                        <input type="file" multiple className="hidden" onChange={(event) => addTaskSubmissionFile(task.id, event)} accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.mp4,.mov,.avi,.webm,.mkv,.mpeg,.mpg" />
                      </label>
                      <button type="button" onClick={() => submitTask(task.id)} className="rounded bg-green-600 px-3 py-2 text-sm text-white">Submit task</button>
                    </div>
                    {(submissionDrafts[task.id]?.attachments || []).length > 0 && (
                      <div className="space-y-2">
                        {(submissionDrafts[task.id]?.attachments || []).map((attachment, attachmentIndex) => (
                          <div key={`${attachment.name}-${attachmentIndex}`} className="flex items-center justify-between rounded border border-blue-200 bg-white px-3 py-2 text-sm">
                            <span>{attachment.name}</span>
                            <button type="button" onClick={() => setSubmissionDrafts((current) => ({
                              ...current,
                              [task.id]: {
                                notes: current[task.id]?.notes || '',
                                attachments: (current[task.id]?.attachments || []).filter((_, idx) => idx !== attachmentIndex),
                              },
                            }))} className="text-red-600">Remove</button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )})}
        {visibleTasks.length === 0 && <div className="card py-12 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500"><ClipboardList className="h-6 w-6" /></div><h3 className="mt-4 font-semibold text-slate-900">{tasks.length === 0 ? 'No tasks assigned yet' : 'No matching tasks'}</h3><p className="mt-1 text-sm text-slate-500">{tasks.length === 0 ? 'Your mentor’s assignments will show up here when they’re ready.' : 'Try another status filter or search term.'}</p></div>}
      </div>

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-5xl rounded-lg bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div>
                <p className="font-semibold">{preview.attachment.file_name}</p>
                <p className="text-sm text-gray-500">{preview.kind === 'video' ? 'Video preview' : 'Document preview'}</p>
              </div>
              <div className="flex items-center gap-2">
                {(preview.kind === 'document' || preview.kind === 'text') && (
                  <>
                    <button type="button" onClick={() => setPreviewZoom((current) => Math.max(0.8, current - 0.1))} className="rounded border px-3 py-1.5 text-sm">
                      −
                    </button>
                    <button type="button" onClick={() => setPreviewZoom((current) => Math.min(2, current + 0.1))} className="rounded border px-3 py-1.5 text-sm">
                      +
                    </button>
                  </>
                )}
                <button type="button" onClick={() => downloadAttachment(preview.taskId, preview.attachment)} className="rounded border px-3 py-1.5 text-sm">
                  Download
                </button>
                <button type="button" onClick={() => { setPreview(null); setPreviewZoom(1); }} className="rounded border px-3 py-1.5 text-sm">
                  Close
                </button>
              </div>
            </div>
            <div className="max-h-[75vh] overflow-auto bg-gray-50 p-4">
              {preview.kind === 'video' && preview.previewUrl && (
                <video controls autoPlay className="mx-auto w-full max-w-4xl rounded-lg bg-black" src={preview.previewUrl} />
              )}
              {preview.kind === 'document' && preview.previewUrl && (
                <iframe src={preview.previewUrl} className="h-[70vh] w-full rounded-lg border" />
              )}
              {preview.kind === 'text' && preview.previewText && (
                <pre className="whitespace-pre-wrap rounded-lg border bg-white p-4 text-sm" style={{ zoom: previewZoom }}>
                  {preview.previewText}
                </pre>
              )}
              {preview.kind === 'unsupported' && (
                <div className="rounded-lg border border-dashed border-gray-300 bg-white p-8 text-center text-sm text-gray-600">
                  This file type cannot be previewed inline, but you can still download it from the resource card.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
