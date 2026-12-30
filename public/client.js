const socket = io();

let currentAvatar = null;
let mySocketId = null;
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;

// Voice Call Variables
let peerConnection = null;
let localStream = null;
let currentCallSocketId = null;

const configuration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
};

// DOM Elements
const joinScreen = document.getElementById('join-screen');
const chatScreen = document.getElementById('chat-screen');
const avatarInput = document.getElementById('avatar-input');
const avatarPreview = document.getElementById('avatar-preview');
const hidePhotoCheckbox = document.getElementById('hide-photo');
const joinBtn = document.getElementById('join-btn');
const messageInput = document.getElementById('message-input');
const sendBtn = document.getElementById('send-btn');
const messagesDiv = document.getElementById('messages');
const usersList = document.getElementById('users-list');
const userCount = document.getElementById('user-count');
const themeToggle = document.getElementById('theme-toggle');
const leaveBtn = document.getElementById('leave-btn');
const menuToggle = document.getElementById('menu-toggle');
const sidebar = document.querySelector('.sidebar');
const typingIndicator = document.getElementById('typing-indicator');
const typingText = document.getElementById('typing-text');
const imageBtn = document.getElementById('image-btn');
const imageInput = document.getElementById('image-input');
const voiceBtn = document.getElementById('voice-btn');
const changeDpBtn = document.getElementById('change-dp-btn');
const changeDpInput = document.getElementById('change-dp-input');

// Avatar Upload
avatarInput.addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 500 * 1024) return alert('Photo 500KB se chhoti rakho');
  const reader = new FileReader();
  reader.onload = ev => {
    currentAvatar = ev.target.result;
    avatarPreview.innerHTML = `<img src="${currentAvatar}">`;
  };
  reader.readAsDataURL(file);
});

// Join
joinBtn.addEventListener('click', () => {
  const username = document.getElementById('username').value.trim();
  const room = document.getElementById('room').value.trim();
  const password = document.getElementById('password').value.trim();
  const hidePhoto = hidePhotoCheckbox.checked;

  if (!username || !room) return alert('Naam aur Room name zaroori hai!');
  socket.emit('join-room', { username, room, password, avatar: currentAvatar, hidePhoto });
});

socket.on('joined-successfully', data => {
  joinScreen.classList.add('hidden');
  chatScreen.classList.remove('hidden');
  document.getElementById('current-room').textContent = data.room;
  document.getElementById('header-room-name').textContent = data.room;
  document.getElementById('lock-status').textContent =
    document.getElementById('password').value ? '🔒 Locked Room' : '🔓 Open Room';
  mySocketId = socket.id;
  updateUsersList(data.users);
  if (data.messages?.length) data.messages.forEach(msg => renderMessage(msg));
});

socket.on('error-message', msg => alert(msg));

// Render Message
function renderMessage(data) {
  const isOwn = data.socketId === mySocketId;
  const div = document.createElement('div');
  div.className = `message ${isOwn ? 'own' : ''}`;
  div.dataset.id = data.id;

  const avatarHTML = data.avatar ? `<img src="${data.avatar}">` : `<i class="fas fa-user"></i>`;
  let content = '';
  if (data.type === 'image') {
    content = `<img src="${data.image}" class="message-image" onclick="window.open(this.src)">`;
  } else if (data.type === 'voice') {
    content = `<div class="voice-message"><audio controls src="${data.audio}"></audio></div>`;
  } else {
    content = `${escapeHTML(data.text)}${data.edited ? ' <span class="edited-tag">(edited)</span>' : ''}`;
  }

  let actions = '';
  if (isOwn) {
    actions = `<div class="message-actions">
      ${data.type === 'text' ? `<button onclick="editMessage('${data.id}')"><i class="fas fa-pen"></i></button>` : ''}
      <button onclick="deleteMessage('${data.id}')"><i class="fas fa-trash"></i></button>
    </div>`;
  }

  div.innerHTML = `
    <div class="message-avatar">${avatarHTML}</div>
    <div class="message-content">
      ${!isOwn ? `<div class="message-user">${data.user}</div>` : ''}
      <div class="message-text">${content}</div>
      <div class="message-time">${data.time}</div>
      ${actions}
    </div>
  `;
  messagesDiv.appendChild(div);
  messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

socket.on('message', data => renderMessage(data));

// Delete & Edit
window.deleteMessage = id => {
  if (confirm('Message delete karein?')) socket.emit('delete-message', id);
};
socket.on('message-deleted', id => {
  document.querySelector(`.message[data-id="${id}"]`)?.remove();
});

window.editMessage = id => {
  const el = document.querySelector(`.message[data-id="${id}"] .message-text`);
  if (!el) return;
  const old = el.innerText.replace('(edited)', '').trim();
  const neu = prompt('Edit message:', old);
  if (neu && neu.trim() && neu !== old) {
    socket.emit('edit-message', { messageId: id, newText: neu.trim() });
  }
};
socket.on('message-edited', ({ messageId, newText }) => {
  const el = document.querySelector(`.message[data-id="${messageId}"] .message-text`);
  if (el) el.innerHTML = `${escapeHTML(newText)} <span class="edited-tag">(edited)</span>`;
});

// Image
imageBtn.addEventListener('click', () => imageInput.click());
imageInput.addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 1.5 * 1024 * 1024) return alert('Image 1.5MB se chhoti rakho');
  const reader = new FileReader();
  reader.onload = ev => socket.emit('image-message', { image: ev.target.result });
  reader.readAsDataURL(file);
  imageInput.value = '';
});

// Voice Message (Recorded)
voiceBtn.addEventListener('click', async () => {
  if (isRecording) {
    mediaRecorder.stop();
    isRecording = false;
    voiceBtn.classList.remove('recording');
    voiceBtn.innerHTML = '<i class="fas fa-microphone"></i>';
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    mediaRecorder = new MediaRecorder(stream);
    audioChunks = [];
    mediaRecorder.ondataavailable = e => audioChunks.push(e.data);
    mediaRecorder.onstop = () => {
      const blob = new Blob(audioChunks, { type: 'audio/webm' });
      const reader = new FileReader();
      reader.onload = () => socket.emit('voice-message', { audio: reader.result });
      reader.readAsDataURL(blob);
      stream.getTracks().forEach(t => t.stop());
    };
    mediaRecorder.start();
    isRecording = true;
    voiceBtn.classList.add('recording');
    voiceBtn.innerHTML = '<i class="fas fa-stop"></i>';
  } catch (err) {
    alert('Microphone permission do please');
  }
});

// Change DP
changeDpBtn.addEventListener('click', () => changeDpInput.click());
changeDpInput.addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 500 * 1024) return alert('Photo 500KB se chhoti rakho');
  const reader = new FileReader();
  reader.onload = ev => {
    currentAvatar = ev.target.result;
    socket.emit('change-avatar', currentAvatar);
    alert('DP change ho gaya!');
  };
  reader.readAsDataURL(file);
});

socket.on('avatar-changed', () => {});
socket.on('user-joined', d => addSystemMessage(`${d.username} joined`));
socket.on('user-left', u => addSystemMessage(`${u} left`));
socket.on('room-users', u => updateUsersList(u));

// Typing
let typingTimeout;
messageInput.addEventListener('input', () => {
  socket.emit('typing');
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => socket.emit('stop-typing'), 900);
});
socket.on('typing', u => {
  typingText.textContent = `${u} is typing...`;
  typingIndicator.classList.remove('hidden');
});
socket.on('stop-typing', () => typingIndicator.classList.add('hidden'));

// Send Message
function sendMessage() {
  const msg = messageInput.value.trim();
  if (!msg) return;
  socket.emit('chat-message', msg);
  messageInput.value = '';
  socket.emit('stop-typing');
}
sendBtn.addEventListener('click', sendMessage);
messageInput.addEventListener('keypress', e => e.key === 'Enter' && sendMessage());

// Theme
themeToggle.addEventListener('click', () => {
  document.body.classList.toggle('light');
  themeToggle.querySelector('i').className =
    document.body.classList.contains('light') ? 'fas fa-sun' : 'fas fa-moon';
});

// Leave
leaveBtn.addEventListener('click', () => location.reload());
menuToggle.addEventListener('click', () => sidebar.classList.toggle('open'));

// Users List with Call Button
function updateUsersList(users) {
  usersList.innerHTML = '';
  userCount.textContent = users.length;

  users.forEach(u => {
    if (u.id === mySocketId) return;

    const div = document.createElement('div');
    div.className = 'user-item';
    div.innerHTML = `
      <div class="user-avatar">
        ${u.avatar ? `<img src="${u.avatar}">` : `<i class="fas fa-user"></i>`}
      </div>
      <span class="user-name">${u.username}</span>
      <button onclick="startCall('${u.id}', '${u.username}')" title="Voice Call"
              style="margin-left: auto; background: #22c55e; border: none; color: white; 
                     width: 32px; height: 32px; border-radius: 50%; cursor: pointer; 
                     display: flex; align-items: center; justify-content: center;">
        <i class="fas fa-phone"></i>
      </button>
    `;
    usersList.appendChild(div);
  });
}

function addSystemMessage(text) {
  const div = document.createElement('div');
  div.className = 'system-message';
  div.textContent = text;
  messagesDiv.appendChild(div);
  messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

function escapeHTML(t) {
  const d = document.createElement('div');
  d.textContent = t;
  return d.innerHTML;
}

// ======================
// VOICE CALLING (WebRTC)
// ======================
async function startCall(targetSocketId, targetUsername) {
  if (peerConnection) {
    alert('Pehle current call end karo');
    return;
  }

  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    peerConnection = new RTCPeerConnection(configuration);

    localStream.getTracks().forEach(track => {
      peerConnection.addTrack(track, localStream);
    });

    peerConnection.ontrack = (event) => {
      const remoteAudio = document.getElementById('remote-audio');
      if (remoteAudio) remoteAudio.srcObject = event.streams[0];
    };

    peerConnection.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('ice-candidate', {
          to: targetSocketId,
          candidate: event.candidate
        });
      }
    };

    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    currentCallSocketId = targetSocketId;

    socket.emit('call-user', {
      to: targetSocketId,
      offer: offer,
      fromUsername: document.getElementById('username').value
    });

    showCallUI(true, `Calling ${targetUsername}...`);
  } catch (err) {
    alert('Microphone permission do please');
    console.error(err);
  }
}

socket.on('incoming-call', async (data) => {
  const accept = confirm(`${data.fromUsername} aapko call kar raha hai.\n\nAccept karna hai?`);
  if (!accept) {
    socket.emit('end-call', { to: data.from });
    return;
  }

  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    peerConnection = new RTCPeerConnection(configuration);

    localStream.getTracks().forEach(track => {
      peerConnection.addTrack(track, localStream);
    });

    peerConnection.ontrack = (event) => {
      const remoteAudio = document.getElementById('remote-audio');
      if (remoteAudio) remoteAudio.srcObject = event.streams[0];
    };

    peerConnection.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('ice-candidate', {
          to: data.from,
          candidate: event.candidate
        });
      }
    };

    await peerConnection.setRemoteDescription(data.offer);
    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    currentCallSocketId = data.from;

    socket.emit('answer-call', {
      to: data.from,
      answer: answer
    });

    showCallUI(true, `In call with ${data.fromUsername}`);
  } catch (err) {
    alert('Microphone permission do');
    console.error(err);
  }
});

socket.on('call-answered', async (data) => {
  if (peerConnection) {
    await peerConnection.setRemoteDescription(data.answer);
    showCallUI(true, 'Call Connected');
  }
});

socket.on('ice-candidate', async (data) => {
  if (peerConnection) {
    try {
      await peerConnection.addIceCandidate(data.candidate);
    } catch (err) {
      console.error('ICE error:', err);
    }
  }
});

socket.on('call-ended', () => {
  endCall(false);
  alert('Call ended');
});

function endCall(notify = true) {
  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
    localStream = null;
  }
  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }
  if (notify && currentCallSocketId) {
    socket.emit('end-call', { to: currentCallSocketId });
  }
  currentCallSocketId = null;
  showCallUI(false);
}

function showCallUI(show, text = '') {
  const controls = document.getElementById('call-controls');
  if (!controls) return;
  if (show) {
    controls.classList.remove('hidden');
    const status = document.getElementById('call-status');
    if (status) status.textContent = text;
  } else {
    controls.classList.add('hidden');
  }
}

window.startCall = startCall;
window.endCall = endCall;