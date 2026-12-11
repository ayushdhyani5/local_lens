import { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, MapPin, Calendar, Clock, Flag, Pencil, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLocationContext } from '../context/LocationContext';
import { getPostById, deletePost } from '../services/postService';
import { getCategory, timeAgo, formatDistance } from '../utils/formatters';
import BackButton from '../components/common/BackButton';
import ReportModal from '../components/moderation/ReportModal';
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
                    {user && !isOwner && (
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
        </div>
    );
}

export default PostDetails;




