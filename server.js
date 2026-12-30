const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
  maxHttpBufferSize: 5e6
});

app.use(express.static(path.join(__dirname, 'public')));

const rooms = {};

io.on('connection', (socket) => {
  console.log('Connected:', socket.id);

  socket.on('join-room', (data) => {
    const { username, room, password, avatar, hidePhoto } = data;

    if (!username || !room) {
      socket.emit('error-message', 'Username aur Room name zaroori hai');
      return;
    }

    if (rooms[room]) {
      if (rooms[room].password && rooms[room].password !== password) {
        socket.emit('error-message', 'Galat password! Room locked hai.');
        return;
      }
    } else {
      rooms[room] = { password: password || null, users: [], messages: [] };
    }

    rooms[room].users = rooms[room].users.filter(u => u.id !== socket.id);
    rooms[room].users.push({
      id: socket.id,
      username,
      avatar: avatar || null,
      hidePhoto: !!hidePhoto
    });

    socket.username = username;
    socket.room = room;
    socket.avatar = avatar || null;
    socket.hidePhoto = !!hidePhoto;

    socket.join(room);
    console.log(`→ ${username} joined ${room}`);

    socket.to(room).emit('user-joined', {
      username,
      avatar: hidePhoto ? null : avatar
    });

    const safeUsers = rooms[room].users.map(u => ({
      id: u.id,
      username: u.username,
      avatar: u.hidePhoto ? null : u.avatar
    }));

    io.to(room).emit('room-users', safeUsers);

    socket.emit('joined-successfully', {
      room,
      users: safeUsers,
      messages: rooms[room].messages || []
    });
  });

  // Text message
  socket.on('chat-message', (msg) => {
    if (!socket.room) return;

    const messageData = {
      id: Date.now().toString() + Math.random().toString(36).slice(2, 7),
      type: 'text',
      user: socket.username,
      text: msg,
      avatar: socket.hidePhoto ? null : socket.avatar,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      socketId: socket.id,
      edited: false
    };

    rooms[socket.room].messages.push(messageData);
    io.to(socket.room).emit('message', messageData);
  });

  // Image
  socket.on('image-message', (data) => {
    if (!socket.room) return;

    const messageData = {
      id: Date.now().toString() + Math.random().toString(36).slice(2, 7),
      type: 'image',
      user: socket.username,
      image: data.image,
      avatar: socket.hidePhoto ? null : socket.avatar,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      socketId: socket.id
    };

    rooms[socket.room].messages.push(messageData);
    io.to(socket.room).emit('message', messageData);
  });

  // Voice Message
  socket.on('voice-message', (data) => {
    if (!socket.room) return;

    const messageData = {
      id: Date.now().toString() + Math.random().toString(36).slice(2, 7),
      type: 'voice',
      user: socket.username,
      audio: data.audio,
      avatar: socket.hidePhoto ? null : socket.avatar,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      socketId: socket.id
    };

    rooms[socket.room].messages.push(messageData);
    io.to(socket.room).emit('message', messageData);
  });

  // Delete
  socket.on('delete-message', (messageId) => {
    if (!socket.room || !rooms[socket.room]) return;
    const msgs = rooms[socket.room].messages;
    const idx = msgs.findIndex(m => m.id === messageId && m.socketId === socket.id);
    if (idx === -1) return;
    msgs.splice(idx, 1);
    io.to(socket.room).emit('message-deleted', messageId);
  });

  // Edit
  socket.on('edit-message', ({ messageId, newText }) => {
    if (!socket.room || !rooms[socket.room]) return;
    const msg = rooms[socket.room].messages.find(m => m.id === messageId && m.socketId === socket.id);
    if (!msg || msg.type !== 'text') return;
    msg.text = newText;
    msg.edited = true;
    io.to(socket.room).emit('message-edited', { messageId, newText });
  });

  // Change DP
  socket.on('change-avatar', (newAvatar) => {
    if (!socket.room) return;
    socket.avatar = newAvatar;
    const user = rooms[socket.room]?.users.find(u => u.id === socket.id);
    if (user) user.avatar = newAvatar;
    io.to(socket.room).emit('avatar-changed', {
      socketId: socket.id,
      avatar: socket.hidePhoto ? null : newAvatar
    });
  });

  // Typing
  socket.on('typing', () => {
    if (socket.room) socket.to(socket.room).emit('typing', socket.username);
  });

  socket.on('stop-typing', () => {
    if (socket.room) socket.to(socket.room).emit('stop-typing');
  });

  // ======================
  // VOICE CALL SIGNALING
  // ======================
  socket.on('call-user', (data) => {
    io.to(data.to).emit('incoming-call', {
      from: socket.id,
      offer: data.offer,
      fromUsername: data.fromUsername || socket.username
    });
  });

  socket.on('answer-call', (data) => {
    io.to(data.to).emit('call-answered', {
      from: socket.id,
      answer: data.answer
    });
  });

  socket.on('ice-candidate', (data) => {
    io.to(data.to).emit('ice-candidate', {
      from: socket.id,
      candidate: data.candidate
    });
  });

  socket.on('end-call', (data) => {
    io.to(data.to).emit('call-ended', {
      from: socket.id
    });
  });

  // Disconnect
  socket.on('disconnect', () => {
    if (!socket.room || !rooms[socket.room]) return;
    rooms[socket.room].users = rooms[socket.room].users.filter(u => u.id !== socket.id);
    socket.to(socket.room).emit('user-left', socket.username);
    const safeUsers = rooms[socket.room].users.map(u => ({
      id: u.id,
      username: u.username,
      avatar: u.hidePhoto ? null : u.avatar
    }));
    io.to(socket.room).emit('room-users', safeUsers);
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
});