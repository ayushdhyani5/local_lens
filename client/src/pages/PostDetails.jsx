import { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, MapPin, Calendar, Clock, Flag, Pencil, Trash2, Scale, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLocationContext } from '../context/LocationContext';
import { getPostById, deletePost } from '../services/postService';
import { updatePostStatus } from '../services/moderationService';
import { getCategory, timeAgo, formatDistance } from '../utils/formatters';
import BackButton from '../components/common/BackButton';
import ReportModal from '../components/moderation/ReportModal';
import AppealModal from '../components/moderation/AppealModal';
import './PostDetails.css';

function PostDetails() {
    const { id } = useParams();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { user } = useAuth();
    const { location } = useLocationContext();

    const [reporting, setReporting] = useState(false);
    const [reported, setReported] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [actionError, setActionError] = useState('');
    const [appealing, setAppealing] = useState(false);
    const [appealSubmitted, setAppealSubmitted] = useState(false);
    const [flagging, setFlagging] = useState(false);

    const { data: post, isPending, isError, error } = useQuery({
        queryKey: ['post', id, location?.latitude, location?.longitude],
        queryFn: () => getPostById(id, location),
    });

    if (isPending) {
        return (
            <div className="post-details">
                <div className="page-header">
                    <BackButton />
                </div>
                <div className="pd-state">Loading post…</div>
            </div>
        );
    }

    if (isError) {
        return (
            <div className="post-details">
                <div className="page-header">
                    <BackButton />
                </div>
                <div className="pd-state">
                    {error.status === 404 || error.status === 500
                        ? 'This post was not found or has been removed.'
                        : error.message || 'Could not load this post.'}
                </div>
            </div>
        );
    }

    const category = getCategory(post.category);
    const isOwner = !!user && post.author?.id === user.id;
    const isModerator = user?.role === 'MODERATOR';

    const handleDelete = async () => {
        if (!window.confirm('Delete this post? This cannot be undone.')) return;

        setDeleting(true);
        setActionError('');
        try {
            await deletePost(post.id);
            queryClient.invalidateQueries({ queryKey: ['feed'] });
            queryClient.invalidateQueries({ queryKey: ['my-posts'] });
            navigate('/feed', { replace: true });
        } catch (err) {
            setActionError(err.message || 'Could not delete the post.');
            setDeleting(false);
        }
    };

    const handleReported = () => {
        setReporting(false);
        setReported(true);
        queryClient.invalidateQueries({ queryKey: ['feed'] });
        queryClient.invalidateQueries({ queryKey: ['post', id] });
    };

    const handleAppealSubmitted = () => {
        setAppealing(false);
        setAppealSubmitted(true);
        queryClient.invalidateQueries({ queryKey: ['moderation-status'] });
    };

    const handleFlag = async () => {
        const reason = window.prompt('Reason for flagging this post for review:');
        if (reason === null) return;
        setFlagging(true);
        setActionError('');
        try {
            await updatePostStatus(post.id, { status: 'FLAGGED', reason: reason.trim() || undefined });
            queryClient.invalidateQueries({ queryKey: ['post', id] });
            queryClient.invalidateQueries({ queryKey: ['mod'] });
        } catch (err) {
            setActionError(err.message || 'Could not flag the post.');
        } finally {
            setFlagging(false);
        }
    };

    return (
        <div className="post-details">
            <div className="page-header">
                <BackButton />
                <span className="pd-kicker" style={{ color: category.color }}>
                    {category.emoji} {category.label}
                </span>
            </div>

            {post.status === 'FLAGGED' && (
                <div className="pd-notice">
                    This post is hidden from the feed while moderators review reports about it.
                </div>
            )}

            {post.status === 'PENDING_REVIEW' && (
                <div className="pd-notice">
                    This post is held for moderation review and is not visible in the feed.
                </div>
            )}

            {(post.status === 'REMOVED' || post.status === 'REJECTED') && (
                <div className="pd-notice pd-notice-danger">
                    <EyeOff size={15} />
                    <span>
                        This post was {post.status === 'REMOVED' ? 'removed' : 'not approved'} by the
                        moderation team and is hidden from the feed.
                        {post.moderation_reason && ` Reason: ${post.moderation_reason}`}
                    </span>
                </div>
            )}

            <article className="pd-card" style={{ '--cat-color': category.color }}>
                <h1 className="pd-title">{post.title}</h1>

                <div className="pd-meta">
                    <span className="pd-author">
                        {post.author?.name || 'Unknown'}
                        {post.author?.is_verified && (
                            <BadgeCheck size={16} className="pd-verified" aria-label="Verified" />
                        )}
                    </span>
                    <span>
                        <Clock size={14} />
                        {timeAgo(post.created_at)}
                    </span>
                    {post.distance_km != null && (
                        <span>
                            <MapPin size={14} />
                            {formatDistance(post.distance_km)}
                        </span>
                    )}
                    {post.locality_name && <span>{post.locality_name}</span>}
                </div>

                {post.image_url && <img className="pd-image" src={post.image_url} alt="" />}

                <p className="pd-content">{post.content}</p>

                {post.category === 'EVENT' && post.event_date && (
                    <p className="pd-event">
                        <Calendar size={16} />
                        {new Date(post.event_date).toLocaleString()}
                    </p>
                )}

                {post.expires_at && (
                    <p className="pd-expiry">
                        Visible in the feed until {new Date(post.expires_at).toLocaleString()}
                    </p>
                )}

                {actionError && <div className="pd-error">{actionError}</div>}

                <div className="pd-actions">
                    {isOwner && (
                        <Link to={`/posts/${post.id}/edit`} className="pd-btn">
                            <Pencil size={14} />
                            Edit
                        </Link>
                    )}
                    {(isOwner || isModerator) && (
                        <button
                            type="button"
                            className="pd-btn pd-btn-danger"
                            onClick={handleDelete}
                            disabled={deleting}
                        >
                            <Trash2 size={14} />
                            {deleting ? 'Deleting…' : 'Delete'}
                        </button>
                    )}
                    {isOwner && ['REMOVED', 'REJECTED'].includes(post.status) && (
                        <button
                            type="button"
                            className="pd-btn"
                            onClick={() => setAppealing(true)}
                            disabled={appealSubmitted}
                        >
                            <Scale size={14} />
                            {appealSubmitted ? 'Appeal submitted' : 'Appeal decision'}
                        </button>
                    )}
                    {isModerator && ['REMOVED', 'REJECTED'].includes(post.status) && (
                        <button
                            type="button"
                            className="pd-btn"
                            onClick={async () => {
                                if (!window.confirm('Restore this post? It will become visible in the feed again.')) return;
                                setFlagging(true);
                                setActionError('');
                                try {
                                    await updatePostStatus(post.id, { status: 'ACTIVE' });
                                    queryClient.invalidateQueries({ queryKey: ['post', id] });
                                    queryClient.invalidateQueries({ queryKey: ['mod'] });
                                    queryClient.invalidateQueries({ queryKey: ['feed'] });
                                } catch (err) {
                                    setActionError(err.message || 'Could not restore the post.');
                                } finally {
                                    setFlagging(false);
                                }
                            }}
                            disabled={flagging}
                        >
                            Restore post
                        </button>
                    )}
                    {isModerator && post.status === 'ACTIVE' && (
                        <button
                            type="button"
                            className="pd-btn"
                            onClick={handleFlag}
                            disabled={flagging}
                        >
                            <Flag size={14} />
                            {flagging ? 'Flagging…' : 'Flag for review'}
                        </button>
                    )}
                    {user && !isOwner && !['REMOVED', 'REJECTED'].includes(post.status) && (
                        <button
                            type="button"
                            className="pd-btn"
                            onClick={() => setReporting(true)}
                            disabled={reported}
                        >
                            <Flag size={14} />
                            {reported ? 'Reported' : 'Report'}
                        </button>
                    )}
                </div>
            </article>

            {reporting && (
                <ReportModal
                    post={post}
                    onClose={() => setReporting(false)}
                    onReported={handleReported}
                />
            )}

            {appealing && (
                <AppealModal
                    post={post}
                    onClose={() => setAppealing(false)}
                    onSubmitted={handleAppealSubmitted}
                />
            )}
        </div>
    );
}

export default PostDetails;




