# Collaborative Whiteboard Application

A high-performance, real-time collaborative whiteboard application built with the MERN stack (MongoDB, Express, React, Node.js) and Socket.IO.

## Overview

This project is a fully-featured digital whiteboard designed for seamless remote collaboration, brainstorming, and technical diagramming. It provides an infinite canvas where multiple users can sketch, write, and ideate together in real time with minimal latency. Built with performance in mind, the application leverages the HTML5 Canvas API and optimized Socket.IO event broadcasting.

## Key Features

- Infinite Canvas: Boundless drawing area with smooth panning, zooming, and viewport tracking.
- Real-Time Collaboration: See cursors move and strokes appear instantly as multiple users draw together.
- Smart Shape Recognition: Intelligently detects and converts strokes into perfect rectangles or ellipses using geometric heuristics.
- Gradual Eraser: Intuitively rub away parts of pen strokes just like a real eraser.
- Image Uploads: Drag, drop, and resize images onto your board.
- Sticky Notes & Text Tool: Add sticky notes and floating text with a seamless UI.
- Board Management: Create multiple boards, manage permissions, and invite others via view-only or edit-access share links.
- Theming: Seamlessly switch between Light and Dark mode with dynamic contrast adaptations.
- Undo/Redo History: Robust local history tracking for uninterrupted workflows.

## Technology Stack

### Client
- React 18 & Vite
- Zustand (State Management)
- Socket.IO-Client
- Vanilla CSS (Custom Variables for Theming)

### Server
- Node.js & Express.js
- Socket.IO (Real-time Sync)
- MongoDB & Mongoose
- JSON Web Tokens (JWT Authentication)

## Installation & Setup

### Prerequisites
- Node.js (v18.0.0 or higher)
- MongoDB Connection String

### Backend Setup
1. Navigate to the server directory:
   `cd server`
2. Install dependencies:
   `npm install`
3. Create a `.env` file with the following configurations:
   ```
   PORT=5000
   MONGO_URI=your_mongodb_connection_string
   JWT_SECRET=your_jwt_secret
   CLIENT_URL=http://localhost:5173
   GOOGLE_CLIENT_ID=your_google_client_id
   GOOGLE_CLIENT_SECRET=your_google_client_secret
   GOOGLE_CALLBACK_URL=http://localhost:5000/api/auth/google/callback
   ```
4. Start the server:
   `npm run dev`

### Frontend Setup
1. Navigate to the client directory:
   `cd client`
2. Install dependencies:
   `npm install`
3. Create a `.env` file with the following configuration:
   ```
   VITE_API_URL=http://localhost:5000
   ```
4. Start the client:
   `npm run dev`

### Usage
Open your browser and navigate to `http://localhost:5173`.
