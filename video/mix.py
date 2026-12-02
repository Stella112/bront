# Audio: voiceover clips at their scene starts + a soft synthesized pad (ducked under the voice) + whooshes on cuts.
import json, subprocess
tl = json.load(open("out/timeline.json"))
total = tl["total"]
starts = tl["starts"]

# 1) whoosh (pink noise burst, band-limited, shaped)
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "anoisesrc=color=pink:duration=0.9:sample_rate=48000:amplitude=0.5",
  "-af", "highpass=f=500,lowpass=f=5000,afade=t=in:d=0.45:curve=exp,afade=t=out:st=0.45:d=0.45,volume=0.35", "audio/whoosh.wav"], check=True)

# 2) pad: detuned sine pairs, slow swells; chord moves A minor -> F major -> C -> G every ~20 s
chords = [[110, 164.81, 220, 261.63, 329.63], [87.31, 130.81, 174.61, 220, 261.63], [65.41, 130.81, 196, 261.63, 329.63], [98, 146.83, 196, 246.94, 293.66]]
seg = 20.0
terms = []
for ci, ch in enumerate(chords):
    # each chord gates on over a repeating 80 s cycle with soft crossfades
    gate = f"(0.5-0.5*cos(2*PI*max(0,min(1,(mod(t,{seg*4})-{ci*seg}+3)/6))))*(0.5+0.5*cos(2*PI*max(0,min(1,(mod(t,{seg*4})-{(ci+1)*seg}+3)/6))*0.5))"
    gate = f"(between(mod(t,{seg*4}),{ci*seg}-3,{(ci+1)*seg}+3)*(0.5-0.5*cos(PI*min(1,max(0,(mod(t,{seg*4})-{ci*seg}+3)/6))))*(0.5+0.5*cos(PI*min(1,max(0,(mod(t,{seg*4})-{(ci+1)*seg}+3)/6)))))"
    for k, f in enumerate(ch):
        a = 0.05 / (1 + k * 0.35)
        terms.append(f"{gate}*{a:.4f}*(sin(2*PI*{f}*t)+0.7*sin(2*PI*{f*1.003:.3f}*t+{k}))*(0.75+0.25*sin(2*PI*{0.07+k*0.013:.3f}*t))")
expr = "+".join(terms)
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"aevalsrc='{expr}':s=48000:d={total:.2f}",
  "-af", f"lowpass=f=1800,aecho=0.8:0.7:120|240:0.25|0.18,afade=t=in:d=2,afade=t=out:st={total-3:.2f}:d=3,volume=0.9", "audio/pad.wav"], check=True)

# 3) voice track
inputs, filt = [], []
for i, s in enumerate(starts):
    inputs += ["-i", f"audio/{s['id']}.mp3"]
    filt.append(f"[{i}:a]aresample=48000,adelay={int(s['start']*1000)}|{int(s['start']*1000)},apad[v{i}]")
n = len(starts)
filt.append("".join(f"[v{i}]" for i in range(n)) + f"amix=inputs={n}:normalize=0:duration=longest,atrim=0:{total:.2f},highpass=f=70,acompressor=threshold=0.12:ratio=3:attack=5:release=120,volume=1.35[voice]")
# whooshes on scene changes (skip the first)
inputs += ["-i", "audio/whoosh.wav", "-i", "audio/pad.wav"]
wi, pi = n, n + 1
cuts = [s["start"] - 0.45 for s in starts[1:]]
filt.append(f"[{wi}:a]asplit={len(cuts)}" + "".join(f"[w{i}]" for i in range(len(cuts))))
for i, c in enumerate(cuts):
    filt.append(f"[w{i}]adelay={int(c*1000)}|{int(c*1000)},apad[wd{i}]")
filt.append("".join(f"[wd{i}]" for i in range(len(cuts))) + f"amix=inputs={len(cuts)}:normalize=0,atrim=0:{total:.2f}[wh]")
filt.append("[voice]asplit=2[vo1][vo2]")
filt.append(f"[{pi}:a]volume=0.55[padin]")
filt.append("[padin][vo2]sidechaincompress=threshold=0.03:ratio=6:attack=30:release=400[padd]")
filt.append(f"[vo1][padd][wh]amix=inputs=3:normalize=0:duration=first,alimiter=limit=0.95,atrim=0:{total:.2f}[out]")
cmd = ["ffmpeg", "-y", "-loglevel", "error"] + inputs + ["-filter_complex", ";".join(filt), "-map", "[out]", "-ar", "48000", "-c:a", "pcm_s16le", "out/mix.wav"]
subprocess.run(cmd, check=True)
print("mix ok", round(total, 2))
