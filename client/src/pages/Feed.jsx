import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
    MapPin,
    LocateFixed,
    PlusCircle,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLocationContext } from '../context/LocationContext';
import { getNearbyFeed } from '../services/postService';
import { CATEGORIES } from '../utils/formatters';
import PostCard from '../components/feed/PostCard';
import ReportModal from '../components/moderation/ReportModal';
import './Feed.css';

const PAGE_SIZE = 10;
const RADIUS_OPTIONS = [5, 10];

function Feed() {
    const {
        location,
        localityName,
        status,
        error: locationError,
        radius,
        setRadius,
        requestLocation,
    } = useLocationContext();
    const { user } = useAuth();
    const queryClient = useQueryClient();

    const [category, setCategory] = useState('');
    const [page, setPage] = useState(1);
    const [reportingPost, setReportingPost] = useState(null);
    const [reportedIds, setReportedIds] = useState(() => new Set());
    const [notice, setNotice] = useState(null);

    // Fetch the feed. The queryKey lists everything the result depends on:
    // when any of these values change, TanStack Query fetches again.
    const { data, isPending, isError, error, isFetching, refetch } = useQuery({
        queryKey: ['feed', location?.latitude, location?.longitude, radius, category, page],
        queryFn: () =>
            getNearbyFeed({
                latitude: location.latitude,
                longitude: location.longitude,
                radius_km: radius,
                category: category || undefined,
                page,
                limit: PAGE_SIZE,
            }),
        enabled: !!location,               // don't fetch until we know the location
        placeholderData: keepPreviousData, // keep old posts visible while new ones load
    });

    const posts = data?.data?.posts ?? [];
    const pagination = data?.data?.pagination;

    const changeRadius = (km) => {
        setRadius(km);
        setPage(1);
    };

    const changeCategory = (value) => {
        setCategory(value);
        setPage(1);
    };

    const goToPage = (next) => {
        setPage(next);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const handleReported = ({ post }) => {
        const reportedId = reportingPost.id;
        setReportingPost(null);
        setReportedIds((prev) => new Set(prev).add(reportedId));

        if (post.status !== 'ACTIVE') {
            setNotice('Thanks for reporting. This post is now hidden pending moderator review.');
            queryClient.invalidateQueries({ queryKey: ['feed'] }); // reload the feed
        } else {
            setNotice('Thanks for reporting. A moderator will review this post.');
        }
    };

    // No location yet: ask for it
    if (!location) {
        return (
            <div className="feed">
                <h1>Nearby feed</h1>
                <div className="feed-empty">
                    <MapPin size={32} />
                    <p>We need your location to show what's happening near you.</p>
                    {status === 'unavailable' && <p className="feed-error">{locationError}</p>}
                    <button type="button" className="feed-primary-btn" onClick={requestLocation}>
                        <LocateFixed size={16} />
                        Get my location
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="feed">
            <div className="feed-header">
                <h1>Nearby feed</h1>
                <Link to="/create-post" className="feed-primary-btn">
                    <PlusCircle size={16} />
                    New post
                </Link>
            </div>

            {/* Location bar */}
            <div className="feed-location">
                <div className="feed-location-name">
                    <MapPin size={18} />
                    <span title={localityName || ''}>{localityName || 'Your location'}</span>
                </div>
                <button type="button" onClick={requestLocation}>
                    <LocateFixed size={14} />
                    Refresh
                </button>
            </div>

            {/* Radius toggle + category pills */}
            <div className="feed-controls">
                <div className="radius-toggle" role="group" aria-label="Search radius">
                    {RADIUS_OPTIONS.map((km) => (
                        <button
                            key={km}
                            type="button"
                            className={radius === km ? 'active' : ''}
                            onClick={() => changeRadius(km)}
                        >
                            {km} km
                        </button>
                    ))}
                </div>

                <div className="category-pills">
                    <button
                        type="button"
                        className={`category-pill ${category === '' ? 'active' : ''}`}
                        onClick={() => changeCategory('')}
                    >
                        All
                    </button>
                    {CATEGORIES.map((c) => (
                        <button
                            key={c.value}
                            type="button"
                            className={`category-pill ${category === c.value ? 'active' : ''}`}
                            onClick={() => changeCategory(c.value)}
                        >
                            {c.emoji} {c.label}
                        </button>
                    ))}
                </div>
            </div>

            {notice && <p className="feed-notice">{notice}</p>}

            {isFetching && !isPending && <p className="feed-updating">Updating…</p>}

            {/* Loading skeletons */}
            {isPending && (
                <div className="feed-list">
                    {[1, 2, 3].map((n) => (
                        <div key={n} className="skeleton-card" />
                    ))}
                </div>
            )}

            {/* Error */}
            {isError && (
                <div className="feed-error">
                    <p>{error.message || 'Failed to load the feed.'}</p>
                    <button type="button" onClick={() => refetch()}>
                        Try again
                    </button>
                </div>
            )}

            {/* Empty */}
            {!isPending && !isError && posts.length === 0 && (
                <div className="feed-empty">
                    <p>No updates within {radius} km yet. Be the first to post!</p>
                    <Link to="/create-post" className="feed-primary-btn">
                        <PlusCircle size={16} />
                        Create a post
                    </Link>
                </div>
            )}

            {/* Posts */}
            {!isPending && posts.length > 0 && (
                <div className="feed-list">
                    {posts.map((post) => (
                        <PostCard
                            key={post.id}
                            post={post}
                            canReport={!!user && post.author?.id !== user.id}
                            reported={reportedIds.has(post.id)}
                            onReport={(p) => {
                                setNotice(null);
                                setReportingPost(p);
                            }}
                        />
                    ))}
                </div>
            )}

            {/* Pagination: always shown when there are posts */}
            {pagination && posts.length > 0 && (
                <div className="feed-pagination">
                    <button
                        type="button"
                        aria-label="First page"
                        disabled={!pagination.hasPrevPage || isFetching}
                        onClick={() => goToPage(1)}
                    >
                        <ChevronsLeft size={16} />
                    </button>

                    <button
                        type="button"
                        disabled={!pagination.hasPrevPage || isFetching}
                        onClick={() => goToPage(page - 1)}
                    >
                        <ChevronLeft size={16} />
                        Previous
                    </button>

                    <span>
                        Page {pagination.page} of {pagination.totalPages}
                    </span>

                    <button
                        type="button"
                        disabled={!pagination.hasNextPage || isFetching}
                        onClick={() => goToPage(page + 1)}
                    >
                        Next
                        <ChevronRight size={16} />
                    </button>

                    <button
                        type="button"
                        aria-label="Last page"
                        disabled={!pagination.hasNextPage || isFetching}
                        onClick={() => goToPage(pagination.totalPages)}
                    >
                        <ChevronsRight size={16} />
                    </button>
                </div>
            )}

            {reportingPost && (
                <ReportModal
                    post={reportingPost}
                    onClose={() => setReportingPost(null)}
                    onReported={handleReported}
                />
            )}
        </div>
    );
}

export default Feed;