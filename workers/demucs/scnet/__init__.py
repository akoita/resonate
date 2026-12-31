"""SCNet (Tong et al., ICASSP 2024, arXiv:2401.13276), vendored unmodified.

`scnet.py` and `separation.py` are from Music-Source-Separation-Training
(models/scnet at 84b1eac0887756b4f1a9d7a1ff49105939749ed2), which carries the
model of starrytong/SCNet. Both are MIT licensed; see LICENSE in this directory.
"""

from .scnet import SCNet

__all__ = ["SCNet"]
