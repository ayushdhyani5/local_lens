import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
    getFlaggedPosts,
    updatePostStatus,
    warnUser,
    getReports,
    resolveReport,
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

const reasonLabel = (value) => REPORT_REASONS.find((r) => r.value === value)?.label || value;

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
        } catch (err) {
            setMessage({ type: 'error', text: err.message || 'Something went wrong. Please try again.' });
        } finally {
            setBusyId(null);
        }
    };

    return { busyId, message, run };
}

function FlaggedPosts() {
    const [page, setPage] = useState(1);
    const [penalize, setPenalize] = useState({});
    const { busyId, message, run } = useModAction();

    const { data, isPending, isError, error, isFetching } = useQuery({
        queryKey: ['mod', 'flagged', page],
        queryFn: () => getFlaggedPosts({ page, limit: PAGE_SIZE }),
        placeholderData: keepPreviousData,
    });

    const posts = data?.posts ?? [];

    const approve = (post) =>
        run(
            post.id,
            () => updatePostStatus(post.id, { status: 'ACTIVE' }),
            `"${post.title}" was approved and is back in the feed.`
        );

    const remove = (post) => {
        if (!window.confirm(`Remove "${post.title}"? It will disappear from every feed.`)) return;
        run(
            post.id,
            () => updatePostStatus(post.id, { status: 'REMOVED', penalize_author: !!penalize[post.id] }),
            `"${post.title}" was removed.`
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

    return (
        <>
            {message && <div className={`mod-message ${message.type}`}>{message.text}</div>}

            {isPending && <p className="mod-loading">Loading flagged posts…</p>}

            {isError && (
                <div className="mod-message error">{error.message || 'Could not load flagged posts.'}</div>
            )}

            {!isPending && !isError && posts.length === 0 && (
                <div className="mod-empty">No flagged posts. Everything is clear.</div>
            )}

            {posts.length > 0 && (
                <div className="mod-list">
                    {posts.map((post) => {
                        const category = getCategory(post.category);
                        const busy = busyId === post.id;

                        return (
                            <article key={post.id} className="mod-card">
                                <header className="mod-card-head">
                                    <span className="mod-cat" style={{ color: category.color }}>
                                        {category.emoji} {category.label}
                                    </span>
                                    <span className="status-badge" data-status="FLAGGED">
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
                                        onClick={() => remove(post)}
                                    >
                                        Remove
                                    </button>
                                    <button
                                        type="button"
                                        className="mod-btn"
                                        disabled={busy}
                                        onClick={() => warn(post)}
                                    >
                                        Warn author
                                    </button>
                                </div>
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
    const { busyId, message, run } = useModAction();

    const { data, isPending, isError, error, isFetching } = useQuery({
        queryKey: ['mod', 'reports', status, page],
        queryFn: () => getReports({ status, page, limit: PAGE_SIZE }),
        placeholderData: keepPreviousData,
    });

    const reports = data?.reports ?? [];

    const changeStatus = (value) => {
        setStatus(value);
        setPage(1);
    };

    const removePost = (report) => {
        if (!window.confirm(`Remove "${report.post.title}"? All its pending reports will be resolved.`)) return;
        run(
            report.id,
            () => resolveReport(report.id, { status: 'RESOLVED_REMOVED' }),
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
                                    {report.post.status === 'REMOVED' ? (
                                        <span className="mod-post-title">{report.post.title}</span>
                                    ) : (
                                        <Link to={`/posts/${report.post.id}`} className="mod-post-title">
                                            {report.post.title}
                                        </Link>
                                    )}
                                </div>

                                {report.status === 'PENDING' ? (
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

function ModDashboard() {
    const [tab, setTab] = useState('flagged');

    return (
        <div className="mod">
            <div className="page-header">
                <BackButton />
                <h1>Moderation</h1>
            </div>

            <div className="mod-tabs" role="tablist">
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'flagged'}
                    className={tab === 'flagged' ? 'active' : ''}
                    onClick={() => setTab('flagged')}
                >
                    Flagged posts
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'reports'}
                    className={tab === 'reports' ? 'active' : ''}
                    onClick={() => setTab('reports')}
                >
                    Reports
                </button>
            </div>

            {tab === 'flagged' ? <FlaggedPosts /> : <ReportsQueue />}
        </div>
    );
}

export default ModDashboard;