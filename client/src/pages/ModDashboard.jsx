import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
    getFlaggedPosts,
    updatePostStatus,
    warnUser,
    getReports,
    resolveReport,
    getStats,
    getAuditLog,
    getAppeals,
    decideAppeal,
    suspendUser,
    getWarnings,
    reverseWarning,
} from '../services/moderationService';
import { REPORT_REASONS } from '../services/reportService';
import { getCategory, getPostStatus, timeAgo } from '../utils/formatters';
import BackButton from '../components/common/BackButton';
import Pagination from '../components/common/Pagination';
import './ModDashboard.css';

const PAGE_SIZE = 10;

const REPORT_FILTERS = [
    { value: 'PENDING', label: 'Pending' },
    { value: 'RESOLVED_REMOVED', label: 'Removed' },
    { value: 'RESOLVED_DISMISSED', label: 'Dismissed' },
];

const FLAG_STATUS_FILTERS = [
    { value: '', label: 'Held posts' },
    { value: 'FLAGGED', label: 'Flagged' },
    { value: 'PENDING_REVIEW', label: 'Pending review' },
    { value: 'REMOVED', label: 'Removed' },
    { value: 'REJECTED', label: 'Rejected' },
];

const APPEAL_FILTERS = [
    { value: 'PENDING', label: 'Pending' },
    { value: 'ACCEPTED', label: 'Accepted' },
    { value: 'REJECTED', label: 'Rejected' },
];

const CATEGORIES = ['ALERT', 'TRAFFIC', 'NEWS', 'EVENT', 'ANNOUNCEMENT', 'LOST_FOUND', 'COMMUNITY'];

const reasonLabel = (value) => REPORT_REASONS.find((r) => r.value === value)?.label || value;

const auditActionLabel = (action) =>
    (action || '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

function useModAction() {
    const queryClient = useQueryClient();
    const [busyId, setBusyId] = useState(null);
    const [message, setMessage] = useState(null);

    const run = async (id, action, successText) => {
        setBusyId(id);
        setMessage(null);
        try {
            await action();
            setMessage({ type: 'success', text: successText });
            queryClient.invalidateQueries({ queryKey: ['mod'] });
            queryClient.invalidateQueries({ queryKey: ['feed'] });
            queryClient.invalidateQueries({ queryKey: ['notifications'] });
        } catch (err) {
            setMessage({ type: 'error', text: err.message || 'Something went wrong. Please try again.' });
        } finally {
            setBusyId(null);
        }
    };

    return { busyId, message, run, setMessage };
}

function ScreeningBadge({ screening }) {
    if (!screening || !screening.severity || screening.severity === 'NONE') return null;
    const flags = screening.flags || [];
    return (
        <div className={`mod-screening sev-${screening.severity.toLowerCase()}`}>
            <strong>Auto-screen: {screening.severity}</strong>
            {flags.length > 0 && (
                <span>{flags.map((f) => f.type.replace(/_/g, ' ')).join(', ')}</span>
            )}
        </div>
    );
}

function StatsBar() {
    const { data } = useQuery({ queryKey: ['mod', 'stats'], queryFn: getStats });
    if (!data) return null;
    const s = data.stats;
    const cards = [
        { label: 'Pending reports', value: s.pending_reports },
        { label: 'Held posts', value: s.flagged_posts },
        { label: 'Emergency held', value: s.pending_alerts },
        { label: 'Pending appeals', value: s.pending_appeals },
        { label: 'Suspended users', value: s.suspended_users },
        { label: 'Removed posts', value: s.removed_posts },
    ];
    return (
        <div className="mod-stats">
            {cards.map((c) => (
                <div key={c.label} className="mod-stat">
                    <strong>{c.value}</strong>
                    <span>{c.label}</span>
                </div>
            ))}
            {data.recentActions.length > 0 && (
                <div className="mod-recent">
                    <h3>Recent actions</h3>
                    <ul>
                        {data.recentActions.slice(0, 5).map((a) => (
                            <li key={a.id}>
                                <strong>{auditActionLabel(a.action)}</strong>
                                {a.post?.title ? ` — ${a.post.title}` : ''}
                                {a.user?.name ? ` (${a.user.name})` : ''}
                                <span className="mod-meta-inline"> · {timeAgo(a.created_at)}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}

function FlaggedPosts() {
    const [page, setPage] = useState(1);
    const [penalize, setPenalize] = useState({});
    const [reasons, setReasons] = useState({});
    const [filters, setFilters] = useState({ search: '', category: '', status: '' });
    const { busyId, message, run, setMessage } = useModAction();

    const { data, isPending, isError, error, isFetching } = useQuery({
        queryKey: ['mod', 'flagged', page, filters],
        queryFn: () => getFlaggedPosts({ page, limit: PAGE_SIZE, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) }),
        placeholderData: keepPreviousData,
    });

    const posts = data?.posts ?? [];

    const approve = (post) =>
        run(
            post.id,
            () => updatePostStatus(post.id, { status: 'ACTIVE' }),
            `"${post.title}" was approved and is back in the feed.`
        );

    const decide = (post, status) => {
        const reason = (reasons[post.id] || '').trim();
        if (!reason) {
            setMessage({
                type: 'error',
                text: 'Please enter a reason before removing or rejecting a post.',
            });
            return;
        }
        const verb = status === 'REMOVED' ? 'Remove' : 'Reject';
        if (!window.confirm(`${verb} "${post.title}"? The author will be notified with this reason.`)) return;
        run(
            post.id,
            () =>
                updatePostStatus(post.id, {
                    status,
                    reason,
                    penalize_author: !!penalize[post.id],
                }),
            `"${post.title}" was ${status === 'REMOVED' ? 'removed' : 'rejected'}.`
        );
    };

    const warn = (post) => {
        if (!window.confirm(`Warn ${post.author.name} and deduct 10 reputation points?`)) return;
        run(
            post.id,
            () => warnUser(post.author.id, { points: 10, reason: `Warning for post "${post.title}"` }),
            `${post.author.name} was warned (−10 reputation).`
        );
    };

    const suspend = (post) => {
        const reason = window.prompt(`Suspension reason for ${post.author.name}:`);
        if (reason === null) return;
        if (reason.trim().length < 3) {
            setMessage({ type: 'error', text: 'A suspension reason of at least 3 characters is required.' });
            return;
        }
        const hours = Number(window.prompt('Suspension duration in hours (default 72):', '72')) || 72;
        run(
            post.id,
            () => suspendUser(post.author.id, { reason: reason.trim(), duration_hours: hours }),
            `${post.author.name} was suspended for ${hours}h.`
        );
    };

    return (
        <>
            <div className="mod-filter-bar">
                <input
                    type="search"
                    className="mod-search"
                    placeholder="Search title or content…"
                    value={filters.search}
                    onChange={(e) => { setFilters((f) => ({ ...f, search: e.target.value })); setPage(1); }}
                />
                <select
                    className="mod-select"
                    value={filters.category}
                    onChange={(e) => { setFilters((f) => ({ ...f, category: e.target.value })); setPage(1); }}
                    aria-label="Filter by category"
                >
                    <option value="">All categories</option>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select
                    className="mod-select"
                    value={filters.status}
                    onChange={(e) => { setFilters((f) => ({ ...f, status: e.target.value })); setPage(1); }}
                    aria-label="Filter by status"
                >
                    {FLAG_STATUS_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
            </div>

            {message && <div className={`mod-message ${message.type}`}>{message.text}</div>}

            {isPending && <p className="mod-loading">Loading flagged posts…</p>}

            {isError && (
                <div className="mod-message error">{error.message || 'Could not load flagged posts.'}</div>
            )}

            {!isPending && !isError && posts.length === 0 && (
                <div className="mod-empty">No posts awaiting review. Everything is clear.</div>
            )}

            {posts.length > 0 && (
                <div className="mod-list">
                    {posts.map((post) => {
                        const category = getCategory(post.category);
                        const busy = busyId === post.id;
                        const isAlert = post.category === 'ALERT';

                        return (
                            <article key={post.id} className={`mod-card ${isAlert ? 'mod-card-alert' : ''}`}>
                                <header className="mod-card-head">
                                    <span className="mod-cat" style={{ color: category.color }}>
                                        {category.emoji} {category.label}
                                    </span>
                                    {isAlert && <span className="mod-emergency">EMERGENCY — review first</span>}
                                    <span className="status-badge" data-status={post.status}>
                                        {post.reports_count} reports
                                    </span>
                                </header>

                                <h3 className="mod-title">
                                    <Link to={`/posts/${post.id}`}>{post.title}</Link>
                                </h3>
                                <p className="mod-content">{post.content}</p>
                                <p className="mod-meta">
                                    By {post.author.name} · reputation {post.author.reputation_score} ·{' '}
                                    {timeAgo(post.created_at)}
                                    {post.locality_name && ` · ${post.locality_name}`}
                                </p>

                                <ScreeningBadge screening={post.screening} />

                                {post.moderation_reason && (
                                    <p className="mod-meta">Decision reason: {post.moderation_reason}</p>
                                )}

                                {post.reports.length > 0 && (
                                    <ul className="mod-reports">
                                        {post.reports.map((report) => (
                                            <li key={report.id}>
                                                <strong>{reasonLabel(report.reason)}</strong>
                                                {' '}by {report.reporter.name}
                                                {report.description && `: “${report.description}”`}
                                            </li>
                                        ))}
                                    </ul>
                                )}

                                {['REMOVED', 'REJECTED'].includes(post.status) ? (
                                    <div className="mod-actions">
                                        <button
                                            type="button"
                                            className="mod-btn mod-btn-approve"
                                            disabled={busy}
                                            onClick={() =>
                                                run(
                                                    post.id,
                                                    () => updatePostStatus(post.id, { status: 'ACTIVE' }),
                                                    `"${post.title}" was restored and is back in the feed.`
                                                )
                                            }
                                        >
                                            Restore post
                                        </button>
                                        <button
                                            type="button"
                                            className="mod-btn"
                                            disabled={busy}
                                            onClick={() => warn(post)}
                                        >
                                            Warn author
                                        </button>
                                        <button
                                            type="button"
                                            className="mod-btn"
                                            disabled={busy}
                                            onClick={() => suspend(post)}
                                        >
                                            Suspend author
                                        </button>
                                    </div>
                                ) : (
                                    <>
                                <input
                                    type="text"
                                    className="mod-reason-input"
                                    placeholder="Reason shown to the author (required to remove/reject)"
                                    maxLength={1000}
                                    value={reasons[post.id] || ''}
                                    onChange={(e) =>
                                        setReasons((prev) => ({ ...prev, [post.id]: e.target.value }))
                                    }
                                />

                                <label className="mod-check">
                                    <input
                                        type="checkbox"
                                        checked={!!penalize[post.id]}
                                        onChange={(e) =>
                                            setPenalize((prev) => ({ ...prev, [post.id]: e.target.checked }))
                                        }
                                    />
                                    Also deduct 15 reputation points from the author when removing
                                </label>

                                <div className="mod-actions">
                                    <button
                                        type="button"
                                        className="mod-btn mod-btn-approve"
                                        disabled={busy}
                                        onClick={() => approve(post)}
                                    >
                                        Approve
                                    </button>
                                    <button
                                        type="button"
                                        className="mod-btn mod-btn-remove"
                                        disabled={busy}
                                        onClick={() => decide(post, 'REMOVED')}
                                    >
                                        Remove
                                    </button>
                                    <button
                                        type="button"
                                        className="mod-btn"
                                        disabled={busy}
                                        onClick={() => decide(post, 'REJECTED')}
                                    >
                                        Reject
                                    </button>
                                    <button
                                        type="button"
                                        className="mod-btn"
                                        disabled={busy}
                                        onClick={() => warn(post)}
                                    >
                                        Warn author
                                    </button>
                                    <button
                                        type="button"
                                        className="mod-btn"
                                        disabled={busy}
                                        onClick={() => suspend(post)}
                                    >
                                        Suspend author
                                    </button>
                                </div>
                                    </>
                                )}
                            </article>
                        );
                    })}
                </div>
            )}

            <Pagination pagination={data?.pagination} onChange={setPage} disabled={isFetching} />
        </>
    );
}

function ReportsQueue() {
    const [status, setStatus] = useState('PENDING');
    const [page, setPage] = useState(1);
    const [reasons, setReasons] = useState({});
    const [filters, setFilters] = useState({ search: '', reason: '', category: '' });
    const { busyId, message, run } = useModAction();

    const { data, isPending, isError, error, isFetching } = useQuery({
        queryKey: ['mod', 'reports', status, page, filters],
        queryFn: () => getReports({ status, page, limit: PAGE_SIZE, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) }),
        placeholderData: keepPreviousData,
    });

    const reports = data?.reports ?? [];

    const changeStatus = (value) => {
        setStatus(value);
        setPage(1);
    };

    const removePost = (report) => {
        const reason = (reasons[report.id] || '').trim();
        if (!window.confirm(`Remove "${report.post.title}"? All its pending reports will be resolved.`)) return;
        run(
            report.id,
            () => resolveReport(report.id, { status: 'RESOLVED_REMOVED', reason }),
            'Post removed and all its pending reports resolved.'
        );
    };

    const dismiss = (report) =>
        run(
            report.id,
            () => resolveReport(report.id, { status: 'RESOLVED_DISMISSED' }),
            'Report dismissed. If it was the last one on a flagged post, the post is back in the feed.'
        );

    return (
        <>
            <div className="mod-filters" role="group" aria-label="Report status">
                {REPORT_FILTERS.map((f) => (
                    <button
                        key={f.value}
                        type="button"
                        className={status === f.value ? 'active' : ''}
                        onClick={() => changeStatus(f.value)}
                    >
                        {f.label}
                    </button>
                ))}
            </div>

            <div className="mod-filter-bar">
                <input
                    type="search"
                    className="mod-search"
                    placeholder="Search posts…"
                    value={filters.search}
                    onChange={(e) => { setFilters((f) => ({ ...f, search: e.target.value })); setPage(1); }}
                />
                <select
                    className="mod-select"
                    value={filters.reason}
                    onChange={(e) => { setFilters((f) => ({ ...f, reason: e.target.value })); setPage(1); }}
                    aria-label="Filter by report reason"
                >
                    <option value="">All reasons</option>
                    {REPORT_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
                <select
                    className="mod-select"
                    value={filters.category}
                    onChange={(e) => { setFilters((f) => ({ ...f, category: e.target.value })); setPage(1); }}
                    aria-label="Filter by category"
                >
                    <option value="">All categories</option>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
            </div>

            {message && <div className={`mod-message ${message.type}`}>{message.text}</div>}

            {isPending && <p className="mod-loading">Loading reports…</p>}

            {isError && <div className="mod-message error">{error.message || 'Could not load reports.'}</div>}

            {!isPending && !isError && reports.length === 0 && (
                <div className="mod-empty">No reports here.</div>
            )}

            {reports.length > 0 && (
                <div className="mod-list">
                    {reports.map((report) => {
                        const postStatus = getPostStatus(report.post);
                        const busy = busyId === report.id;

                        return (
                            <article key={report.id} className="mod-card">
                                <header className="mod-card-head">
                                    <span className="mod-reason">{reasonLabel(report.reason)}</span>
                                    <span className="mod-meta-inline">
                                        {timeAgo(report.created_at)} · by {report.reporter.name}
                                    </span>
                                </header>

                                {report.description && <p className="mod-quote">“{report.description}”</p>}

                                <div className="mod-post-ref">
                                    <span className="status-badge" data-status={postStatus.key}>
                                        {postStatus.label}
                                    </span>
                                    {['REMOVED', 'REJECTED'].includes(report.post.status) ? (
                                        <span className="mod-post-title">{report.post.title}</span>
                                    ) : (
                                        <Link to={`/posts/${report.post.id}`} className="mod-post-title">
                                            {report.post.title}
                                        </Link>
                                    )}
                                </div>

                                {report.status === 'PENDING' ? (
                                    <>
                                        <input
                                            type="text"
                                            className="mod-reason-input"
                                            placeholder="Reason shown to the author when removing (optional)"
                                            maxLength={1000}
                                            value={reasons[report.id] || ''}
                                            onChange={(e) =>
                                                setReasons((prev) => ({
                                                    ...prev,
                                                    [report.id]: e.target.value,
                                                }))
                                            }
                                        />
                                        <div className="mod-actions">
                                            <button
                                                type="button"
                                                className="mod-btn mod-btn-remove"
                                                disabled={busy}
                                                onClick={() => removePost(report)}
                                            >
                                                Remove post
                                            </button>
                                            <button
                                                type="button"
                                                className="mod-btn"
                                                disabled={busy}
                                                onClick={() => dismiss(report)}
                                            >
                                                Dismiss report
                                            </button>
                                        </div>
                                    </>
                                ) : (
                                    <p className="mod-meta">
                                        Reviewed {report.reviewed_at ? timeAgo(report.reviewed_at) : ''}
                                    </p>
                                )}
                            </article>
                        );
                    })}
                </div>
            )}

            <Pagination pagination={data?.pagination} onChange={setPage} disabled={isFetching} />
        </>
    );
}

function AppealsQueue() {
    const [status, setStatus] = useState('PENDING');
    const [page, setPage] = useState(1);
    const [reasons, setReasons] = useState({});
    const { busyId, message, run } = useModAction();

    const { data, isPending, isError, error, isFetching } = useQuery({
        queryKey: ['mod', 'appeals', status, page],
        queryFn: () => getAppeals({ status, page, limit: PAGE_SIZE }),
        placeholderData: keepPreviousData,
    });

    const appeals = data?.appeals ?? [];

    const decide = (appeal, decision) => {
        const reason = (reasons[appeal.id] || '').trim();
        const verb = decision === 'ACCEPTED' ? 'accept' : 'reject';
        if (!window.confirm(`${verb === 'accept' ? 'Accept' : 'Reject'} this appeal? The user will be notified.`)) return;
        run(
            appeal.id,
            () => decideAppeal(appeal.id, { decision, reason: reason || undefined }),
            `Appeal ${decision.toLowerCase()} successfully.`
        );
    };

    return (
        <>
            <div className="mod-filters" role="group" aria-label="Appeal status">
                {APPEAL_FILTERS.map((f) => (
                    <button
                        key={f.value}
                        type="button"
                        className={status === f.value ? 'active' : ''}
                        onClick={() => { setStatus(f.value); setPage(1); }}
                    >
                        {f.label}
                    </button>
                ))}
            </div>

            {message && <div className={`mod-message ${message.type}`}>{message.text}</div>}

            {isPending && <p className="mod-loading">Loading appeals…</p>}

            {isError && <div className="mod-message error">{error.message || 'Could not load appeals.'}</div>}

            {!isPending && !isError && appeals.length === 0 && (
                <div className="mod-empty">No appeals here.</div>
            )}

            {appeals.length > 0 && (
                <div className="mod-list">
                    {appeals.map((appeal) => {
                        const busy = busyId === appeal.id;
                        const postStatus = getPostStatus(appeal.post);
                        return (
                            <article key={appeal.id} className="mod-card">
                                <header className="mod-card-head">
                                    <span className="mod-reason">Appeal — {appeal.appellant.name}</span>
                                    <span className="mod-meta-inline">{timeAgo(appeal.created_at)}</span>
                                </header>

                                <p className="mod-quote">“{appeal.reason}”</p>

                                <div className="mod-post-ref">
                                    <span className="status-badge" data-status={postStatus.key}>
                                        {postStatus.label}
                                    </span>
                                    <Link to={`/posts/${appeal.post.id}`} className="mod-post-title">
                                        {appeal.post.title}
                                    </Link>
                                </div>

                                {appeal.status === 'PENDING' ? (
                                    <>
                                        <input
                                            type="text"
                                            className="mod-reason-input"
                                            placeholder="Decision note shown to the user (optional)"
                                            maxLength={1000}
                                            value={reasons[appeal.id] || ''}
                                            onChange={(e) =>
                                                setReasons((prev) => ({ ...prev, [appeal.id]: e.target.value }))
                                            }
                                        />
                                        <div className="mod-actions">
                                            <button
                                                type="button"
                                                className="mod-btn mod-btn-approve"
                                                disabled={busy}
                                                onClick={() => decide(appeal, 'ACCEPTED')}
                                            >
                                                Accept appeal
                                            </button>
                                            <button
                                                type="button"
                                                className="mod-btn mod-btn-remove"
                                                disabled={busy}
                                                onClick={() => decide(appeal, 'REJECTED')}
                                            >
                                                Reject appeal
                                            </button>
                                        </div>
                                    </>
                                ) : (
                                    <p className="mod-meta">
                                        Decided {appeal.decided_at ? timeAgo(appeal.decided_at) : ''}
                                        {appeal.decision_reason && ` — ${appeal.decision_reason}`}
                                    </p>
                                )}
                            </article>
                        );
                    })}
                </div>
            )}

            <Pagination pagination={data?.pagination} onChange={setPage} disabled={isFetching} />
        </>
    );
}

function AuditLog() {
    const [page, setPage] = useState(1);
    const [action, setAction] = useState('');

    const { data, isPending, isError, error, isFetching } = useQuery({
        queryKey: ['mod', 'audit', page, action],
        queryFn: () => getAuditLog({ page, limit: PAGE_SIZE, action: action || undefined }),
        placeholderData: keepPreviousData,
    });

    const actions = data?.actions ?? [];

    return (
        <>
            <div className="mod-filter-bar">
                <input
                    type="text"
                    className="mod-search"
                    placeholder="Filter by action (e.g. POST_REMOVED)…"
                    value={action}
                    onChange={(e) => { setAction(e.target.value); setPage(1); }}
                />
            </div>

            {isPending && <p className="mod-loading">Loading audit log…</p>}

            {isError && <div className="mod-message error">{error.message || 'Could not load audit log.'}</div>}

            {!isPending && !isError && actions.length === 0 && (
                <div className="mod-empty">No moderation actions recorded yet.</div>
            )}

            {actions.length > 0 && (
                <div className="mod-list">
                    {actions.map((a) => (
                        <article key={a.id} className="mod-card">
                            <header className="mod-card-head">
                                <span className="mod-reason">{auditActionLabel(a.action)}</span>
                                <span className="mod-meta-inline">
                                    {timeAgo(a.created_at)} · by {a.moderator?.name || 'system'}
                                </span>
                            </header>
                            {a.post?.title && (
                                <p className="mod-meta">
                                    Post: <Link to={`/posts/${a.post.id}`}>{a.post.title}</Link>
                                </p>
                            )}
                            {a.user?.name && (
                                <p className="mod-meta">User: {a.user.name} ({a.user.email})</p>
                            )}
                            {(a.previous_status || a.new_status) && (
                                <p className="mod-meta">
                                    {a.previous_status || '—'} → {a.new_status || '—'}
                                </p>
                            )}
                            {a.reason && <p className="mod-quote">“{a.reason}”</p>}
                        </article>
                    ))}
                </div>
            )}

            <Pagination pagination={data?.pagination} onChange={setPage} disabled={isFetching} />
        </>
    );
}

function WarningsQueue() {
    const [page, setPage] = useState(1);
    const { busyId, message, run } = useModAction();

    const { data, isPending, isError, error, isFetching } = useQuery({
        queryKey: ['mod', 'warnings', page],
        queryFn: () => getWarnings({ page, limit: PAGE_SIZE }),
        placeholderData: keepPreviousData,
    });

    const warnings = data?.warnings ?? [];

    const reverse = (w) => {
        if (!window.confirm(`Reverse this warning for ${w.user.name}? ${w.points_deducted} reputation points will be restored.`)) return;
        run(
            w.id,
            () => reverseWarning(w.id),
            `Warning reversed — ${w.points_deducted} reputation points restored to ${w.user.name}.`
        );
    };

    return (
        <>
            {message && <div className={`mod-message ${message.type}`}>{message.text}</div>}

            {isPending && <p className="mod-loading">Loading warnings…</p>}

            {isError && <div className="mod-message error">{error.message || 'Could not load warnings.'}</div>}

            {!isPending && !isError && warnings.length === 0 && (
                <div className="mod-empty">No warnings have been issued.</div>
            )}

            {warnings.length > 0 && (
                <div className="mod-list">
                    {warnings.map((w) => {
                        const busy = busyId === w.id;
                        return (
                            <article key={w.id} className="mod-card">
                                <header className="mod-card-head">
                                    <span className="mod-reason">Warning — {w.user.name}</span>
                                    <span className="mod-meta-inline">
                                        {timeAgo(w.created_at)} · by {w.moderator.name}
                                    </span>
                                </header>
                                <p className="mod-meta">
                                    −{w.points_deducted} reputation
                                    {w.reason && ` · ${w.reason}`}
                                </p>
                                {w.reversed_at ? (
                                    <p className="mod-meta">Reversed {timeAgo(w.reversed_at)}</p>
                                ) : (
                                    <div className="mod-actions">
                                        <button
                                            type="button"
                                            className="mod-btn mod-btn-approve"
                                            disabled={busy}
                                            onClick={() => reverse(w)}
                                        >
                                            Reverse warning
                                        </button>
                                    </div>
                                )}
                            </article>
                        );
                    })}
                </div>
            )}

            <Pagination pagination={data?.pagination} onChange={setPage} disabled={isFetching} />
        </>
    );
}

function ModDashboard() {
    const [tab, setTab] = useState('flagged');

    return (
        <div className="mod">
            <div className="page-header">
                <BackButton />
                <h1>Moderation</h1>
            </div>

            <StatsBar />

            <div className="mod-tabs" role="tablist">
                {[
                    ['flagged', 'Review queue'],
                    ['reports', 'Reports'],
                    ['appeals', 'Appeals'],
                    ['warnings', 'Warnings'],
                    ['audit', 'Audit log'],
                ].map(([key, label]) => (
                    <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={tab === key}
                        className={tab === key ? 'active' : ''}
                        onClick={() => setTab(key)}
                    >
                        {label}
                    </button>
                ))}
            </div>

            {tab === 'flagged' && <FlaggedPosts />}
            {tab === 'reports' && <ReportsQueue />}
            {tab === 'appeals' && <AppealsQueue />}
            {tab === 'warnings' && <WarningsQueue />}
            {tab === 'audit' && <AuditLog />}
        </div>
    );
}

export default ModDashboard;
