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

export const getPostById = async (id, coords) => {
    const params = coords ? { latitude: coords.latitude, longitude: coords.longitude } : {};
    const res = await api.get(`/posts/${id}`, { params });
    return res.data.data.post;
};

export const getMyPosts = async ({ page = 1, limit = 10 } = {}) => {
    const res = await api.get('/posts/me', { params: { page, limit } });
    return res.data.data;
};

export const updatePost = async (id, changes) => {
    const res = await api.patch(`/posts/${id}`, changes);
    return res.data.data.post;
};

export const deletePost = async (id) => {
    await api.delete(`/posts/${id}`);
};