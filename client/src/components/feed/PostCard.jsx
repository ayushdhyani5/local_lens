import { Link } from 'react-router-dom';
import { BadgeCheck, MapPin, Calendar, Flag } from 'lucide-react';
import { getCategory, timeAgo, formatDistance } from '../../utils/formatters';
import './PostCard.css';

function PostCard({ post, canReport, reported, onReport }) {
    const category = getCategory(post.category);

    return (
        <article className="post-card" style={{ '--cat-color': category.color }}>
            <header className="post-card-header">
                <span className="post-badge">
                    {category.emoji} {category.label}
                </span>
                <span className="post-time">{timeAgo(post.created_at)}</span>
            </header>

            <h2 className="post-title">
                <Link to={`/posts/${post.id}`}>{post.title}</Link>
            </h2>
            <p className="post-content">{post.content}</p>

            {post.image_url && (
                <img className="post-image" src={post.image_url} alt="" loading="lazy" />
            )}

            {post.category === 'EVENT' && post.event_date && (
                <p className="post-event">
                    <Calendar size={14} />
                    {new Date(post.event_date).toLocaleString()}
                </p>
            )}

            <footer className="post-card-footer">
                <span className="post-meta">
                    <MapPin size={14} />
                    {formatDistance(post.distance_km)}
                    {post.locality_name && ` · ${post.locality_name}`}
                </span>
                <span className="post-author">
                    {post.author?.name || 'Unknown'}
                    {post.author?.is_verified && (
                        <BadgeCheck size={14} className="post-verified" aria-label="Verified" />
                    )}
                </span>
            </footer>

            {canReport && (
                <button
                    type="button"
                    className="post-report"
                    onClick={() => onReport(post)}
                    disabled={reported}
                >
                    <Flag size={14} />
                    {reported ? 'Reported' : 'Report'}
                </button>
            )}
        </article>
    );
}

export default PostCard;