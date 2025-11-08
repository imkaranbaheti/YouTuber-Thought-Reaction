// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', function() {
    // Check if we're on YouTube
    chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
        const currentTab = tabs[0];
        const isYouTube = currentTab.url && (
            currentTab.url.includes('youtube.com/watch') || 
            currentTab.url.includes('youtu.be/') ||
            currentTab.url.includes('youtube.com/shorts/')
        );
        
        if (!isYouTube) {
            // Replace entire popup with error message
            showNotOnYouTubeError();
            return;
        }
        
        // Continue with normal initialization
        initializePopup();
    });
});

// Show error when not on YouTube
function showNotOnYouTubeError() {
    // Clear entire body and show error
    document.body.innerHTML = `
        <style>
            body {
                width: 400px;
                min-height: 200px;
                margin: 0;
                padding: 0;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                display: flex;
                align-items: center;
                justify-content: center;
            }
            .error-container {
                background: rgba(255, 255, 255, 0.95);
                border-radius: 12px;
                padding: 30px;
                text-align: center;
                margin: 20px;
                box-shadow: 0 10px 30px rgba(0, 0, 0, 0.2);
            }
            .error-icon {
                font-size: 48px;
                margin-bottom: 15px;
            }
            .error-title {
                color: #333;
                font-size: 20px;
                font-weight: 600;
                margin-bottom: 10px;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
            }
            .error-message {
                color: #666;
                font-size: 14px;
                line-height: 1.5;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
            }
            .youtube-link {
                margin-top: 20px;
                display: inline-block;
                padding: 10px 20px;
                background: #ff0000;
                color: white;
                text-decoration: none;
                border-radius: 6px;
                font-weight: 600;
                font-size: 14px;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
                transition: transform 0.2s;
            }
            .youtube-link:hover {
                transform: translateY(-2px);
                box-shadow: 0 5px 15px rgba(255, 0, 0, 0.3);
            }
        </style>
        <div class="error-container">
            <div class="error-icon">🚫</div>
            <h2 class="error-title">Not on YouTube</h2>
            <p class="error-message">
                This extension only works on YouTube videos.<br>
                Please navigate to a YouTube video to start logging your thoughts.
            </p>
            <a href="https://youtube.com" target="_blank" class="youtube-link">
                Go to YouTube →
            </a>
        </div>
    `;
}

// Main initialization - only runs on YouTube
function initializePopup() {
    // Get references to DOM elements
    const thoughtInput = document.getElementById('thought-input');
    const logThoughtBtn = document.getElementById('log-thought-btn');
    const timelineBtn = document.getElementById('timeline-btn');
    const thoughtsContainer = document.getElementById('thoughts-container');
    const scrollToTopBtn = document.getElementById('scroll-to-top');
    
    // Load existing thoughts when popup opens
    loadThoughts();
    
    // Event Listeners
    logThoughtBtn.addEventListener('click', logThought);
    timelineBtn.addEventListener('click', openTimeline);
    scrollToTopBtn.addEventListener('click', scrollToTop);
    
    // Monitor scroll position for scroll button visibility
    thoughtsContainer.addEventListener('scroll', function() {
        if (thoughtsContainer.scrollTop > 100) {
            scrollToTopBtn.classList.add('visible');
        } else {
            scrollToTopBtn.classList.remove('visible');
        }
    });
    
    // Allow Enter key to submit (Shift+Enter for new line)
    thoughtInput.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            logThought();
        }
    });
}

// Function to get current video timestamp
async function getCurrentVideoTime() {
    try {
        const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
        
        // Double-check we're still on YouTube
        if (!tab.url || !tab.url.includes('youtube.com')) {
            return 0;
        }
        
        const results = await chrome.scripting.executeScript({
            target: {tabId: tab.id},
            func: () => {
                const video = document.querySelector('video');
                return video ? Math.floor(video.currentTime) : 0;
            }
        });
        
        return results[0]?.result || 0;
    } catch (error) {
        console.error('Error getting video time:', error);
        return 0;
    }
}

// Function to log a thought
function logThought() {
    const thoughtInput = document.getElementById('thought-input');
    const logThoughtBtn = document.getElementById('log-thought-btn');
    const thoughtText = thoughtInput.value.trim();
    
    if (!thoughtText) {
        // Subtle animation to indicate empty input
        thoughtInput.style.borderColor = '#ff4444';
        setTimeout(() => {
            thoughtInput.style.borderColor = '#e0e0e0';
        }, 300);
        return;
    }
    
    // Get video info from content script
    chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
        // Final check - ensure we're still on YouTube
        if (!tabs[0].url.includes('youtube.com')) {
            alert('You must be on a YouTube video to log thoughts');
            return;
        }
        
        // Try to get info from content script first
        chrome.tabs.sendMessage(tabs[0].id, {action: 'getVideoInfo'}, function(videoInfo) {
            // If content script fails, use scripting API as backup
            if (chrome.runtime.lastError || !videoInfo) {
                console.log('Content script not available, using scripting API');
                
                // Get video time directly
                chrome.scripting.executeScript({
                    target: {tabId: tabs[0].id},
                    func: () => {
                        const video = document.querySelector('video');
                        const videoTime = video ? Math.floor(video.currentTime) : 0;
                        
                        // Try to get actual title
                        let actualTitle = '';
                        const titleElement = document.querySelector('h1 yt-formatted-string') || 
                                           document.querySelector('h1.ytd-video-primary-info-renderer');
                        if (titleElement) {
                            actualTitle = titleElement.textContent.trim();
                        }
                        
                        return {
                            currentTime: videoTime,
                            title: actualTitle || document.title.replace(' - YouTube', '')
                        };
                    }
                }, (results) => {
                    const scriptResult = results?.[0]?.result || {};
                    
                    // Create video info object
                    videoInfo = {
                        title: scriptResult.title || tabs[0].title.replace(' - YouTube', ''),
                        url: tabs[0].url,
                        videoId: extractVideoId(tabs[0].url),
                        currentTime: scriptResult.currentTime || 0
                    };
                    
                    // Save the thought
                    saveThoughtWithInfo(thoughtText, videoInfo, thoughtInput, logThoughtBtn);
                });
                return;
            }
            
            // Content script worked, save the thought
            saveThoughtWithInfo(thoughtText, videoInfo, thoughtInput, logThoughtBtn);
        });
    });
}

// Helper function to save thought with video info
function saveThoughtWithInfo(thoughtText, videoInfo, thoughtInput, logThoughtBtn) {
    // Create thought object with actual video title
    const thought = {
        id: Date.now().toString(),
        text: thoughtText,
        timestamp: new Date().toISOString(),
        videoTimestamp: videoInfo.currentTime || 0,
        url: videoInfo.url,
        title: videoInfo.title || 'Untitled Video',
        videoId: videoInfo.videoId
    };
    
    console.log('Saving thought:', thought);
    
    // Save thought to storage
    saveThought(thought);
    
    // Clear input
    thoughtInput.value = '';
    
    // Add visual feedback
    logThoughtBtn.textContent = 'Saved! ✅';
    setTimeout(() => {
        logThoughtBtn.textContent = 'Log Your Thoughts 💡';
    }, 1000);
}

// Function to save thought to Chrome storage
function saveThought(thought) {
    chrome.storage.local.get(['thoughts'], function(result) {
        const thoughts = result.thoughts || [];
        thoughts.unshift(thought); // Add to beginning
        
        // Keep only last 100 thoughts in popup storage for performance
        if (thoughts.length > 100) {
            thoughts.pop();
        }
        
        chrome.storage.local.set({thoughts: thoughts}, function() {
            // Reload thoughts to update display
            loadThoughts();
        });
    });
}

// Function to load and display thoughts
function loadThoughts() {
    chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
        const currentUrl = tabs[0].url;
        const currentVideoId = extractVideoId(currentUrl);
        
        chrome.storage.local.get(['thoughts'], function(result) {
            const allThoughts = result.thoughts || [];
            
            // Filter thoughts for current video
            const videoThoughts = currentVideoId 
                ? allThoughts.filter(t => t.videoId === currentVideoId)
                : allThoughts.filter(t => t.url === currentUrl);
            
            displayThoughts(videoThoughts);
        });
    });
}

// Function to display thoughts in the container
function displayThoughts(thoughts) {
    const thoughtsContainer = document.getElementById('thoughts-container');
    if (!thoughtsContainer) return;
    
    if (thoughts.length === 0) {
        thoughtsContainer.innerHTML = '<p class="no-thoughts">No thoughts logged yet. Start sharing your reactions!</p>';
        return;
    }
    
    thoughtsContainer.innerHTML = '';
    
    // Show most recent thoughts first (already sorted by unshift)
    thoughts.forEach(thought => {
        const thoughtElement = createThoughtElement(thought);
        thoughtsContainer.appendChild(thoughtElement);
    });
    
    console.log(`Displayed ${thoughts.length} thoughts for current video`);
}

// Function to create a thought element
function createThoughtElement(thought) {
    const div = document.createElement('div');
    div.className = 'thought-item';
    div.dataset.thoughtId = thought.id;
    
    const thoughtText = document.createElement('p');
    thoughtText.className = 'thought-text';
    thoughtText.textContent = thought.text;
    
    const meta = document.createElement('div');
    meta.className = 'thought-meta';
    
    const metaLeft = document.createElement('div');
    metaLeft.className = 'meta-left';
    
    // Add video timestamp if available
    if (thought.videoTimestamp !== undefined) {
        const videoTime = document.createElement('a');
        videoTime.className = 'video-timestamp';
        videoTime.textContent = formatVideoTime(thought.videoTimestamp);
        videoTime.title = 'Jump to this moment in the video';
        videoTime.href = '#';
        videoTime.onclick = (e) => {
            e.preventDefault();
            jumpToVideoTime(thought.videoTimestamp);
        };
        metaLeft.appendChild(videoTime);
    }
    
    const time = document.createElement('span');
    time.className = 'thought-time';
    time.textContent = formatTime(thought.timestamp);
    
    metaLeft.appendChild(time);
    
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'delete-btn';
    deleteBtn.textContent = '🗑️';
    deleteBtn.title = 'Delete thought';
    deleteBtn.onclick = () => deleteThought(thought.id);
    
    meta.appendChild(metaLeft);
    meta.appendChild(deleteBtn);
    
    div.appendChild(thoughtText);
    div.appendChild(meta);
    
    return div;
}

// Function to delete a thought
function deleteThought(thoughtId) {
    chrome.storage.local.get(['thoughts'], function(result) {
        let thoughts = result.thoughts || [];
        thoughts = thoughts.filter(t => t.id !== thoughtId);
        
        chrome.storage.local.set({thoughts: thoughts}, function() {
            loadThoughts();
        });
    });
}

// Function to jump to video timestamp
async function jumpToVideoTime(seconds) {
    try {
        const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
        
        await chrome.scripting.executeScript({
            target: {tabId: tab.id},
            func: (time) => {
                const video = document.querySelector('video');
                if (video) {
                    video.currentTime = time;
                    video.play();
                }
            },
            args: [seconds]
        });
    } catch (error) {
        console.error('Error jumping to video time:', error);
    }
}

// Function to scroll to top
function scrollToTop() {
    const thoughtsContainer = document.getElementById('thoughts-container');
    thoughtsContainer.scrollTop = 0;
}

// Function to open timeline page
function openTimeline() {
    chrome.tabs.create({
        url: chrome.runtime.getURL('timeline.html')
    });
}

// Helper function to extract YouTube video ID
function extractVideoId(url) {
    if (!url) return null;
    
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

// Helper function to format timestamp
function formatTime(timestamp) {
    const date = new Date(timestamp);
    const now = new Date();
    const diff = now - date;
    
    // Less than a minute
    if (diff < 60000) {
        return 'Just now';
    }
    
    // Less than an hour
    if (diff < 3600000) {
        const minutes = Math.floor(diff / 60000);
        return `${minutes} minute${minutes > 1 ? 's' : ''} ago`;
    }
    
    // Less than a day
    if (diff < 86400000) {
        const hours = Math.floor(diff / 3600000);
        return `${hours} hour${hours > 1 ? 's' : ''} ago`;
    }
    
    // Format as date
    return date.toLocaleDateString() + ' ' + date.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
}

// Helper function to format video timestamp in HH:MM:SS
function formatVideoTime(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    
    const pad = (num) => String(num).padStart(2, '0');
    
    if (hours > 0) {
        return `${pad(hours)}:${pad(minutes)}:${pad(secs)}`;
    } else {
        return `${pad(minutes)}:${pad(secs)}`;
    }
}