import ctypes, subprocess, sys, time
from PIL import ImageGrab
k = ctypes.windll.user32
def key(v):
    k.keybd_event(v, 0, 0, 0); time.sleep(.05); k.keybd_event(v, 0, 2, 0)
def shot(n): ImageGrab.grab().save(f'shots/{n}.png')
import os; os.makedirs('shots', exist_ok=True)
subprocess.Popen([sys.argv[1]]); time.sleep(6); shot('1')
key(13); time.sleep(2); shot('2'); key(13); time.sleep(2); shot('3'); key(13); time.sleep(3); shot('4'); time.sleep(40); shot('5'); key(13); time.sleep(12); shot('6')
