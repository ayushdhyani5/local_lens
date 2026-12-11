import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { BadgeCheck, Pencil, Trash2, PlusCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getMyPosts, deletePost } from '../services/postService';
import { getCategory, getPostStatus, timeAgo } from '../utils/formatters';
import BackButton from '../components/common/BackButton';
import Pagination from '../components/common/Pagination';
import './Profile.css';

const PAGE_SIZE = 10;

function Profile() {
    const { user } = useAuth();
    const queryClient = useQueryClient();

    const [page, setPage] = useState(1);
    const [deletingId, setDeletingId] = useState(null);
    const [actionError, setActionError] = useState('');

    const { data, isPending, isError, error, isFetching } = useQuery({
        queryKey: ['my-posts', page],
        queryFn: () => getMyPosts({ page, limit: PAGE_SIZE }),
        placeholderData: keepPreviousData,
    });

    const posts = data?.posts ?? [];
    const pagination = data?.pagination;
    const initial = user?.name?.trim()?.[0]?.toUpperCase() || '?';

    const handleDelete = async (post) => {
        if (!window.confirm(`Delete "${post.title}"? This cannot be undone.`)) return;

        setDeletingId(post.id);
        setActionError('');
        try {
            await deletePost(post.id);
            // If that was the last post on this page, step back one page
            if (posts.length === 1 && page > 1) setPage((p) => p - 1);
            queryClient.invalidateQueries({ queryKey: ['my-posts'] });
            queryClient.invalidateQueries({ queryKey: ['feed'] });
        } catch (err) {
            setActionError(err.message || 'Could not delete the post.');
        } finally {
            setDeletingId(null);
        }
    };

    const goToPage = (next) => {
        setPage(next);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    return (
        <div className="profile">
            <div className="page-header">
                <BackButton />
                <h1>Your profile</h1>
            </div>

            <section className="profile-card">
                <div className="profile-avatar" aria-hidden="true">{initial}</div>

                <div className="profile-info">
                    <h2 className="profile-name">
                        {user.name}
                        {user.is_verified && (
                            <BadgeCheck size={18} className="profile-verified" aria-label="Verified" />
                        )}
                    </h2>
                    <p className="profile-email">{user.email}</p>
                    <div className="profile-tags">
                        <span className="status-badge" data-status={user.role}>
                            {user.role === 'MODERATOR' ? 'Moderator' : 'Member'}
                        </span>
                        {user.created_at && (
                            <span className="profile-since">
                                Joined{' '}
                                {new Date(user.created_at).toLocaleDateString(undefined, {
                                    month: 'long',
                                    year: 'numeric',
                                })}
                            </span>
                        )}
                    </div>
                </div>

                <div className="profile-stats">
                    <div className="profile-stat">
                        <strong>{pagination?.total ?? '–'}</strong>
                        <span>Posts</span>
                    </div>
                    <div className="profile-stat">
                        <strong>{user.reputation_score ?? '–'}</strong>
                        <span>Reputation</span>
                    </div>
                </div>
            </section>

            <div className="profile-section-head">
                <h2>Your posts</h2>
                <Link to="/create-post" className="profile-new">
                    <PlusCircle size={16} />
                    New post
                </Link>
            </div>

            {actionError && <div className="profile-error">{actionError}</div>}

            {isPending && <div className="profile-empty">Loading your posts…</div>}

            {isError && (
                <div className="profile-error">{error.message || 'Could not load your posts.'}</div>
            )}

            {!isPending && !isError && posts.length === 0 && (
                <div className="profile-empty">You haven't posted anything yet.</div>
            )}

            {posts.length > 0 && (
                <ul className="profile-list">
                    {posts.map((post) => {
                        const category = getCategory(post.category);
                        const status = getPostStatus(post);
                        const removed = post.status === 'REMOVED';

                        return (
                            <li
                                key={post.id}
                                className="profile-post"
                                style={{ '--cat-color': category.color }}
                            >
                                <div className="profile-post-main">
                                    <div className="profile-post-top">
                                        <span className="profile-post-cat">{category.label}</span>
                                        <span className="status-badge" data-status={status.key}>
                                            {status.label}
                                        </span>
                                        <span>{timeAgo(post.created_at)}</span>
                                    </div>
                                    {removed ? (
                                        <span className="profile-post-title">{post.title}</span>
                                    ) : (
                                        <Link to={`/posts/${post.id}`} className="profile-post-title">
                                            {post.title}
                                        </Link>
                                    )}
                                </div>

                                <div className="profile-post-actions">
                                    {!removed && (
                                        <Link
                                            to={`/posts/${post.id}/edit`}
                                            className="icon-btn"
                                            aria-label="Edit post"
                                            title="Edit"
                                        >
                                            <Pencil size={15} />
                                        </Link>
                                    )}
                                    <button
                                        type="button"
                                        className="icon-btn icon-btn-danger"
                                        onClick={() => handleDelete(post)}
                                        disabled={deletingId === post.id}
                                        aria-label="Delete post"
                                        title="Delete"
                                    >
                                        <Trash2 size={15} />
                                    </button>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}

            <Pagination pagination={pagination} onChange={goToPage} disabled={isFetching} />
        </div>
    );
}

export default Profile;



