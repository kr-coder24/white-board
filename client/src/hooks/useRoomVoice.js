import { useEffect, useRef, useState } from "react";
import axios from "axios";

export default function useRoomVoice(socket, boardId, shareId) {
  const actions = useRef(null);
  const [status, setStatus] = useState("idle");
  const [people, setPeople] = useState([]);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  const [audioBlocked, setAudioBlocked] = useState(false);

  useEffect(() => {
    if (!socket) return;
    const connections = new Map();
    const members = new Map();
    let stream;
    let iceServers;
    let controller;
    let wanted = false;
    let disposed = false;
    let hasAudio = false;

    function removePeer(id) {
      const peer = connections.get(id);
      if (!peer) return;
      connections.delete(id);
      peer.pc.close();
      if (peer.audio) { peer.audio.pause(); peer.audio.srcObject = null; }
    }

    function stop(message, notify = true) {
      if (!wanted && !stream && !controller) return;
      wanted = false;
      controller?.abort();
      controller = null;
      stream?.getTracks().forEach((track) => track.stop());
      stream = undefined;
      for (const id of connections.keys()) removePeer(id);
      members.clear();
      hasAudio = false;
      if (notify && socket.connected) socket.emit("room-voice-leave");
      if (disposed) return;
      setStatus("idle"); setPeople([]); setMuted(false); setAudioBlocked(false);
      if (typeof message === "string") setError(message);
    }

    function peerFor(id) {
      if (connections.has(id)) return connections.get(id);
      if (!wanted || !stream || !socket.id || id === socket.id || connections.size >= 5) return null;
      const pc = new RTCPeerConnection({ iceServers });
      const peer = { pc, polite: socket.id > id, makingOffer: false, ignoreOffer: false, settingAnswer: false, pending: [], queue: Promise.resolve() };
      connections.set(id, peer);
      const send = (content) => { if (wanted && socket.connected && connections.get(id) === peer) socket.emit("room-voice-signal", { target: id, ...content }); };
      const report = () => { if (wanted && connections.get(id) === peer) setError("A peer could not connect. Leave and rejoin voice to retry."); };
      pc.onicecandidate = ({ candidate }) => { if (candidate) send({ candidate: candidate.toJSON() }); };
      pc.onconnectionstatechange = () => { if (pc.connectionState === "failed") report(); };
      pc.onnegotiationneeded = async () => {
        try {
          peer.makingOffer = true;
          await pc.setLocalDescription();
          send({ description: pc.localDescription.toJSON() });
        } catch { report(); }
        finally { peer.makingOffer = false; }
      };
      pc.ontrack = ({ track, streams }) => {
        if (track.kind !== "audio" || !wanted) return;
        peer.audio ||= new Audio();
        peer.audio.srcObject = streams[0] || new MediaStream([track]);
        hasAudio = true;
        peer.audio.play().catch(() => { if (wanted) setAudioBlocked(true); });
      };
      for (const track of stream.getAudioTracks()) pc.addTrack(track, stream);
      return peer;
    }

    function addMember(member) {
      if (!wanted || !member?.id || member.id === socket.id) return;
      members.set(member.id, member);
      setPeople([...members.values()]);
      peerFor(member.id);
    }

    function left({ id }) {
      members.delete(id);
      removePeer(id);
      setPeople([...members.values()]);
    }

    function incoming({ from, description, candidate }) {
      const peer = peerFor(from);
      if (!peer) return;
      const { pc } = peer;
      peer.queue = peer.queue.then(async () => {
        if (!wanted || connections.get(from) !== peer || pc.signalingState === "closed") return;
        if (description) {
          const canOffer = !peer.makingOffer && (pc.signalingState === "stable" || peer.settingAnswer);
          peer.ignoreOffer = !peer.polite && description.type === "offer" && !canOffer;
          if (peer.ignoreOffer) return;
          peer.settingAnswer = description.type === "answer";
          try { await pc.setRemoteDescription(description); }
          finally { peer.settingAnswer = false; }
          for (const queued of peer.pending.splice(0)) await pc.addIceCandidate(queued).catch(() => {});
          if (description.type === "offer") {
            await pc.setLocalDescription();
            if (wanted && socket.connected) socket.emit("room-voice-signal", { target: from, description: pc.localDescription.toJSON() });
          }
        } else if (candidate && !peer.ignoreOffer) {
          if (pc.remoteDescription) await pc.addIceCandidate(candidate);
          else if (peer.pending.length < 64) peer.pending.push(candidate);
        }
      }).catch(() => { if (wanted && connections.get(from) === peer) setError("A peer could not connect. Leave and rejoin voice to retry."); });
    }

    actions.current = {
      async join() {
        if (wanted || !socket.connected) return;
        if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
          setError("Voice needs a supported browser over HTTPS or localhost."); return;
        }
        wanted = true;
        setError(""); setStatus("joining");
        const request = new AbortController();
        controller = request;
        try {
          const { data } = await axios.get(`/api/rooms/${boardId}/voice-ice`, { params: { shareId }, signal: request.signal });
          iceServers = data.iceServers;
          const microphone = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
          if (request.signal.aborted) { microphone.getTracks().forEach((track) => track.stop()); return; }
          stream = microphone;
          const result = await socket.timeout(8000).emitWithAck("room-voice-join");
          if (request.signal.aborted) return;
          if (!result.ok) throw new Error(result.message);
          for (const member of result.peers) addMember(member);
          setStatus("joined");
        } catch (failure) {
          if (!request.signal.aborted) stop(failure.name === "NotAllowedError" ? "Allow microphone access to join voice." :
            failure.name === "NotFoundError" ? "No microphone is available." : failure.response?.data?.message || failure.message || "Could not join voice.");
        }
      },
      leave: () => stop(),
      toggleMute() {
        const track = stream?.getAudioTracks()[0];
        if (!track) return;
        track.enabled = !track.enabled;
        setMuted(!track.enabled);
        socket.emit("room-voice-mute", !track.enabled);
      },
      async enableAudio() {
        if (!hasAudio) return;
        const playback = await Promise.allSettled([...connections.values()].filter((peer) => peer.audio).map((peer) => peer.audio.play()));
        setAudioBlocked(playback.some(({ status }) => status === "rejected"));
      },
    };

    const disconnected = () => stop("Voice disconnected. Join again when the room reconnects.", false);
    const revoked = ({ canRead }) => { if (!canRead) stop("Room access was revoked.", false); };
    const stopped = ({ message }) => stop(message, false);
    socket.on("room-voice-peer", addMember).on("room-voice-left", left).on("room-voice-signal", incoming)
      .on("disconnect", disconnected).on("board-access", revoked).on("room-voice-stopped", stopped);
    return () => {
      disposed = true;
      actions.current = null;
      stop();
      socket.off("room-voice-peer", addMember).off("room-voice-left", left).off("room-voice-signal", incoming)
        .off("disconnect", disconnected).off("board-access", revoked).off("room-voice-stopped", stopped);
    };
  }, [socket, boardId, shareId]);

  return { status, people, muted, error, audioBlocked,
    join: () => actions.current?.join(), leave: () => actions.current?.leave(),
    toggleMute: () => actions.current?.toggleMute(), enableAudio: () => actions.current?.enableAudio() };
}
