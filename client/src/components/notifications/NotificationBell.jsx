import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { getUnreadCount } from '../../services/notificationService';
import './NotificationBell.css';

function NotificationBell() {
    const { data: unread = 0 } = useQuery({
        queryKey: ['notifications', 'unread-count'],
        queryFn: getUnreadCount,
        refetchInterval: 60000,
        staleTime: 30000,
        retry: false,
    });

    return (
        <Link to="/notifications" className="notif-bell" aria-label={`Notifications${unread > 0 ? ` (${unread} unread)` : ''}`}>
            <Bell size={18} />
            {unread > 0 && (
                <span className="notif-badge" aria-hidden="true">
                    {unread > 99 ? '99+' : unread}
                </span>
            )}
        </Link>
    );
}

export default NotificationBell;
