"""External Windows check. The runner creates a disposable invitation in a temporary directory.
Only its SHA-256 fingerprint is shared with the operator, who activates it in D1.
The plain code never leaves this machine except in HTTPS to the intended Worker.
"""
import hashlib,os,secrets,sys,tempfile,time
from pathlib import Path

host="zero-km-mate-ai.jyp0831.workers.dev"
root=Path(os.environ['RUNNER_TEMP'])
key=root/'mate-once'
if __name__=="__main__":
    assert os.getenv('GITHUB_REPOSITORY')=='junyong290/0km-local'
    assert os.getenv('GITHUB_EVENT_NAME')=='workflow_dispatch'
    if sys.argv[1]=='prepare':
        token=secrets.token_urlsafe(32)
        with key.open('x',encoding='ascii') as f:f.write(token)
        with (root/'mate-fingerprint.txt').open('x',encoding='ascii') as f:
            f.write(hashlib.sha256(token.encode()).hexdigest())
        sys.exit(0)
    assert sys.argv[1]=='verify'
    token=key.read_text('ascii')
    key.unlink()
    code=host+'#'+token
    import korean_ai
    from trial import request
    folder=Path(tempfile.mkdtemp(dir=root))
    for i in range(44):
        try:
            session=request(code,'session')
            break
        except ValueError:time.sleep(3)
    else:raise RuntimeError("Disposable trial was not authorized")
    assert session=={"pages":3,"bytes":10485760,"left":3}
    result=korean_ai.check(code,folder,0,'fresh')
    print('External trial', {k:v for k,v in result.items() if k!='predictions'})
    assert result.get('correct')==6 and result['qc'] and result['reused'] and result['left']==2
    assert request(code,'session')['left']==2
    print('PASS live Workers AI, same-job reuse, 6/6 mapping, local signature and PDF verification')
