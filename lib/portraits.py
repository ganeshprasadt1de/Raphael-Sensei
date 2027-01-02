"""Local character encoder. The detector keeps the original page geometry."""
import os
import sys
from pathlib import Path

os.environ["OPENVINO_TELEMETRY_DISABLED"] = "1"
import numpy as np
import openvino as ov

core = ov.Core()
if "NPU" not in core.available_devices:
    sys.exit(2)
if sys.argv[1:] == ["--probe"]:
    sys.exit(0)
if sys.argv[1:] == ["--identity"]:
    import json
    print(json.dumps({"name": core.get_property("NPU", "FULL_DEVICE_NAME"),
                      "driver": str(core.get_property("NPU", "NPU_DRIVER_VERSION")),
                      "version": ov.__version__}))
    sys.exit(0)

model = core.read_model(sys.argv[1])
model.reshape([1, 3, 224, 224])
cache = Path(__file__).resolve().parents[1] / "runtime" / "npu" / "cache"
encoder = core.compile_model(model, "NPU", {"CACHE_DIR": str(cache)})
request = encoder.create_infer_request()
while count := sys.stdin.buffer.read(1):
    if not 1 <= count[0] <= 6:
        sys.exit(3)
    for _ in range(count[0]):
        data = sys.stdin.buffer.read(3 * 224 * 224 * 4)
        if not data:
            sys.exit(0)
        pixels = np.frombuffer(data, np.float32).reshape(1, 3, 224, 224)
        result = request.infer([pixels])[0]
        if result.size != 768 or not np.isfinite(result).all():
            sys.exit(4)
        sys.stdout.buffer.write(result.astype(np.float32, copy=False).tobytes())
    sys.stdout.buffer.flush()
