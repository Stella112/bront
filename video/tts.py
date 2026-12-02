# Voiceover: edge-tts, voice en-US-AndrewMultilingualNeural. One mp3 per scene + word timings -> audio/vo.json
import asyncio, json, os, subprocess
import edge_tts

VOICE = "en-US-AndrewMultilingualNeural"
RATE = "+4%"
os.makedirs("audio", exist_ok=True)
scenes = json.load(open("narration.json", encoding="utf8"))

async def one(s):
    for attempt in range(4):
        try:
            return await one_try(s)
        except edge_tts.exceptions.NoAudioReceived:
            await asyncio.sleep(3)
    raise RuntimeError("no audio for " + s["id"])

async def one_try(s):
    c = edge_tts.Communicate(s["text"], VOICE, rate=RATE, boundary="WordBoundary")
    words = []
    with open(f"audio/{s['id']}.mp3", "wb") as f:
        async for ch in c.stream():
            if ch["type"] == "audio":
                f.write(ch["data"])
            elif ch["type"] == "WordBoundary":
                words.append({"t": ch["offset"] / 1e7, "d": ch["duration"] / 1e7, "w": ch["text"]})
    dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f"audio/{s['id']}.mp3"]).decode().strip())
    return {"id": s["id"], "text": s["text"], "dur": dur, "words": words}

async def main():
    out = [await one(s) for s in scenes]
    json.dump(out, open("audio/vo.json", "w", encoding="utf8"), indent=1)
    for o in out: print(f"{o['id']:8s} {o['dur']:6.2f}s")
    print("total speech", round(sum(o["dur"] for o in out), 1))

asyncio.run(main())
