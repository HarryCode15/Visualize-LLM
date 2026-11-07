import asyncio
import websockets

async def test_client():
    uri = "ws://localhost:8000/ws/telemetry"
    async with websockets.connect(uri) as websocket:
        print("Connected successfully to WebSocket!")
        for _ in range(3):
            message = await websocket.recv()
            print("Received payload:", message)

asyncio.run(test_client())