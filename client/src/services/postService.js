import api from './api';

export const getNearbyFeed = async ({
    latitude,
    longitude,
    radius_km = 5,
    category,
    page = 1,
    limit = 10,
}) => {
    const params = { latitude, longitude, radius_km, page, limit };

    if (category) {
        params.category = category;
    }

    const res = await api.get('/posts/feed', { params });
    return res.data;
};

// Creates a post. Sent as FormData so an optional image can go with it.
// The backend expects the file in a field named "image".
export const createPost = async ({
    title,
    content,
    category,
    latitude,
    longitude,
    locality_name,
    event_date,
    image,
}) => {
    const formData = new FormData();
    formData.append('title', title);
    formData.append('content', content);
    formData.append('category', category);
    formData.append('latitude', latitude);
    formData.append('longitude', longitude);

    if (locality_name) formData.append('locality_name', locality_name);
    if (event_date) formData.append('event_date', event_date);
    if (image) formData.append('image', image);

    const res = await api.post('/posts', formData);
    return res.data.data.post;
};