/**
 * Content script for YouTube Thought Reaction
 * Extracts the actual video title from YouTube page
 */

// Listen for messages from popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'getVideoInfo') {
        const videoInfo = extractVideoInfo();
        sendResponse(videoInfo);
    }
    return true; // Keep message channel open for async response
});

/**
 * Extract video information from YouTube page
 */
function extractVideoInfo() {
    try {
        // Get the actual video title (not browser tab title)
        let videoTitle = '';
        
        // Try multiple selectors for different YouTube layouts
        const titleSelectors = [
            'h1.ytd-video-primary-info-renderer', // Old layout
            'h1 yt-formatted-string.ytd-video-primary-info-renderer', // New layout
            '#container h1 yt-formatted-string', // Alternative
            'ytd-video-primary-info-renderer h1', // Fallback
            '#title h1' // Mobile
        ];
        
        for (const selector of titleSelectors) {
            const element = document.querySelector(selector);
            if (element && element.textContent) {
                videoTitle = element.textContent.trim();
                break;
            }
        }
        
        // Fallback to meta tags if selectors fail
        if (!videoTitle) {
            const metaTitle = document.querySelector('meta[name="title"]');
            if (metaTitle) {
                videoTitle = metaTitle.content;
            }
        }
        
        // Get video ID
        const urlParams = new URLSearchParams(window.location.search);
        const videoId = urlParams.get('v') || extractVideoIdFromUrl(window.location.href);
        
        // Get current timestamp
        const video = document.querySelector('video');
        const currentTime = video ? Math.floor(video.currentTime) : 0;
        
        return {
            title: videoTitle || document.title,
            url: window.location.href,
            videoId: videoId,
            currentTime: currentTime
        };
        
    } catch (error) {
        console.error('Error extracting video info:', error);
        return {
            title: document.title,
            url: window.location.href,
            videoId: null,
            currentTime: 0
        };
    }
}

/**
 * Extract video ID from URL
 */
function extractVideoIdFromUrl(url) {
    const patterns = [
        /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([^&\n?#]+)/,
        /youtube\.com\/shorts\/([^&\n?#]+)/
    ];
    
    for (const pattern of patterns) {
        const match = url.match(pattern);
        if (match && match[1]) {
            return match[1];
        }
    }
    
    return null;
}

console.log('YouTube Thought Reaction content script loaded');