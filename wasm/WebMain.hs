module Main where

import qualified Data.ByteString as B
import Data.Bits ((.&.))
import Data.Int (Int64)
import qualified Data.Text as T
import Data.Text.Encoding (encodeUtf8)
import Data.Time.Clock.POSIX (getPOSIXTime)
import qualified GuestMemory as Mem
import Interpreter
import Lexer (lexerWithPaths)
import Parser (parseProgram)
import System.Environment (getArgs)
import System.Exit (ExitCode(..), die, exitWith)
import System.IO (hFlush, stdin, stdout, stderr)
import Typecheck (typecheckProgram)

main :: IO ()
main = do
    args <- getArgs
    case args of
        [] -> die "usage: sbpl.wasm FILE [ARGS...]"
        file:_ -> do
            source <- readFile file
            tokens <- lexerWithPaths ["std"] file source >>= either die pure
            parsed <- either die pure (parseProgram file tokens)
            program <- either (die . show) pure (typecheckProgram parsed)
            let argv = map (encodeUtf8 . T.pack) args
            run (evaluateProgram defaultLimits argv [] program)

run :: Evaluation ExecutionResult -> IO ()
run (Done _) = pure ()
run (Failed err) = die (show err)
run (Ask request resume) = case request of
    Print bs mem -> send stdout bs >> reply 0 mem
    Syscall number args mem -> case (number, args) of
        (0, [0, ptr, n])
            | not (Mem.valid mem ptr n) -> reply (-14) mem
            | n == 0 -> reply 0 mem
            | otherwise -> do
                bs <- B.hGetSome stdin (fromIntegral (min n 65536))
                updated (fromIntegral (B.length bs)) mem (Mem.putBytes mem ptr bs)
        (1, [fd, ptr, n]) | fd == 1 || fd == 2 ->
            case Mem.bytes mem ptr (min n 65536) of
                Nothing -> reply (-14) mem
                Just bs -> do
                    send (if fd == 1 then stdout else stderr) bs
                    reply (fromIntegral (B.length bs)) mem
        (0, [_,_,_]) -> reply (-9) mem
        (1, [_,_,_]) -> reply (-9) mem
        (12, [addr]) -> run (resume (Mem.changeBreak addr mem))
        (60, [status]) -> case fromIntegral (status .&. 255) of
            0 -> exitWith ExitSuccess
            code -> exitWith (ExitFailure code)
        (201, [ptr]) -> do
            now <- floor <$> getPOSIXTime
            if ptr == 0 then reply now mem else updated now mem (Mem.store mem ptr 8 now)
        _ -> reply (-38) mem
  where
    reply :: Int64 -> Mem.Memory -> IO ()
    reply code mem = run (resume (code, mem))

    updated code mem = maybe (reply (-14) mem) (reply code)
    send handle bs = B.hPut handle bs >> hFlush handle
